import type { BufferedReader } from "./buffered-reader";

import { defined } from "../../defined";
import { isNonEmpty } from "../../text";

const decoder = new TextDecoder();

/** Streams of an HTTP/1.1 response body. Both close the socket when the body ends, fails or is cancelled. */
export function createChunkedBodyStream(
  br: BufferedReader,
  closeSocket: () => void,
): ReadableStream<Uint8Array> {
  const CRLF = new Uint8Array([13, 10]);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        for (;;) {
          const sizeLineBytes = await br.readUntil(CRLF, 1024, "body");
          const sizeLine = defined(decoder.decode(sizeLineBytes).split(";", 1)[0]).trim();
          if (!isNonEmpty(sizeLine)) {
            continue;
          }
          const chunkSize = Number.parseInt(sizeLine, 16);
          if (!Number.isFinite(chunkSize) || chunkSize < 0) {
            throw new Error(`Invalid HTTP chunk size: ${sizeLine}`);
          }
          if (chunkSize === 0) {
            controller.close();
            closeSocket();
            return;
          }
          const data = await br.readExact(chunkSize);
          await br.readExact(2); // trailing \r\n
          if (data.length > 0) {
            controller.enqueue(data);
            return;
          }
        }
      } catch (error) {
        closeSocket();
        controller.error(error);
      }
    },
    cancel() {
      closeSocket();
    },
  });
}

export function createRawBodyStream(
  br: BufferedReader,
  contentLength: null | number,
  closeSocket: () => void,
): ReadableStream<Uint8Array> {
  let remaining = contentLength;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (remaining !== null && remaining <= 0) {
          controller.close();
          closeSocket();
          return;
        }
        const chunk = await br.readNextChunk();
        if (chunk === null) {
          controller.close();
          closeSocket();
          return;
        }
        if (remaining !== null && chunk.length > remaining) {
          controller.enqueue(chunk.slice(0, remaining));
          remaining = 0;
          controller.close();
          closeSocket();
          return;
        }
        if (remaining !== null) {
          remaining -= chunk.length;
        }
        if (chunk.length > 0) {
          controller.enqueue(chunk);
        }
      } catch (error) {
        closeSocket();
        controller.error(error);
      }
    },
    cancel() {
      closeSocket();
    },
  });
}
