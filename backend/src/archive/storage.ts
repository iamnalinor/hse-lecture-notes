export type ArchiveStoragePort = {
  checkAccess(): Promise<void>;
  putIfAbsent(key: string, body: Uint8Array): Promise<boolean>;
  getBytes(key: string): Promise<null | Uint8Array>;
};

export function r2ToArchiveStorage(bucket: R2Bucket): ArchiveStoragePort {
  const storage: ArchiveStoragePort = {
    async checkAccess() {
      await writeVerified(storage, "archive-check", [{ version: 1 }]);
    },
    async putIfAbsent(key, body) {
      return (
        (await bucket.put(key, body, {
          onlyIf: new Headers({ "If-None-Match": "*" }),
          httpMetadata: { contentType: "application/gzip" },
        })) !== null
      );
    },
    async getBytes(key) {
      const obj = await bucket.get(key);
      return obj === null ? null : new Uint8Array(await obj.arrayBuffer());
    },
  };
  return storage;
}

async function writeAndClose(
  writer: WritableStreamDefaultWriter<BufferSource>,
  raw: BufferSource,
): Promise<void> {
  await writer.write(raw);
  await writer.close();
}

async function gzipBytes(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("gzip");
  const writer = cs.writable.getWriter();
  const writePromise = writeAndClose(writer, raw);
  const out = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  await writePromise;
  return out;
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (const element of arr) {
    hex += element.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
Writes records as gzipped JSON lines under a content-addressed key and reads them back to
verify the checksum. Returns the key.
*/
export async function writeVerified(
  storage: ArchiveStoragePort,
  directory: string,
  records: unknown[],
): Promise<string> {
  const raw = new TextEncoder().encode(
    `${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
  );
  const compressed = await gzipBytes(raw);
  const digest = await sha256HexBytes(compressed);
  const key = `${directory}/${digest}.jsonl.gz`;
  await storage.putIfAbsent(key, compressed);
  const copy = await storage.getBytes(key);
  if (copy === null || (await sha256HexBytes(copy)) !== digest) {
    throw new Error(`Archive checksum verification failed for ${key}`);
  }
  return key;
}

/** The digest covers the previousPart pointer as well as both payloads. */
export async function readVerifiedLink(
  storage: ArchiveStoragePort,
  key: string,
): Promise<null | string | undefined> {
  const bytes = await storage.getBytes(key);
  if (bytes === null || !key.endsWith(`/${await sha256HexBytes(bytes)}.jsonl.gz`)) {
    return undefined;
  }
  const stream = new Response(bytes).body;
  if (stream === null) {
    return undefined;
  }
  const raw = await new Response(stream.pipeThrough(new DecompressionStream("gzip"))).text();
  const part = JSON.parse(raw) as { previousPart: null | string };
  return part.previousPart;
}
