import { ResponseEofError } from "./errors";

/** Buffered byte reader over an async chunk source without losing leftover bytes. */
export class BufferedReader {
  private readonly nextChunkFn: () => Promise<null | Uint8Array>;
  private buf: Uint8Array = new Uint8Array(0);

  constructor(nextChunkFn: () => Promise<null | Uint8Array>) {
    this.nextChunkFn = nextChunkFn;
  }

  private append(chunk: Uint8Array): void {
    if (this.buf.length === 0) {
      this.buf = chunk;
      return;
    }
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);
    this.buf = merged;
  }

  async readExact(n: number): Promise<Uint8Array> {
    while (this.buf.length < n) {
      const chunk = await this.nextChunkFn();
      if (chunk === null) {
        throw new Error(`Unexpected EOF while reading ${n} bytes (got ${this.buf.length})`);
      }
      this.append(chunk);
    }
    const out = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    return out;
  }

  async readUntil(
    delimiter: Uint8Array,
    maxBytes = 65_536,
    stage: "body" | "headers" = "headers",
  ): Promise<Uint8Array> {
    for (;;) {
      const idx = indexOfBytes(this.buf, delimiter);
      // Without a match, the delimiter can start no earlier than in the last bytes of the buffer.
      const minLength = idx === -1 ? this.buf.length - delimiter.length + 1 : idx;
      if (minLength > maxBytes) {
        throw new Error(`Exceeded ${maxBytes} bytes searching for header delimiter`);
      }
      if (idx !== -1) {
        const out = this.buf.slice(0, idx);
        this.buf = this.buf.slice(idx + delimiter.length);
        return out;
      }
      const chunk = await this.nextChunkFn();
      if (chunk === null) {
        throw new ResponseEofError(stage);
      }
      this.append(chunk);
    }
  }

  async readNextChunk(): Promise<null | Uint8Array> {
    if (this.buf.length > 0) {
      const out = this.buf;
      this.buf = new Uint8Array(0);
      return out;
    }
    return await this.nextChunkFn();
  }
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (const [j, element] of needle.entries()) {
      if (haystack[i + j] !== element) {
        continue outer;
      }
    }
    return i;
  }
  return -1;
}
