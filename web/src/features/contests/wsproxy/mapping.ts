import {
  createAbortError,
  type HttpRequest,
  type HttpResponse,
  providerError,
} from "./contract.ts";
import { parseRequestOrigin, sanitizeHttpUrl } from "./url-safety.ts";

export type SerializedRequest = {
  readonly origin: string;
  readonly isReadOnly?: boolean;
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers: [string, string][];
  readonly body: ArrayBuffer | null;
};

const encoder = new TextEncoder();

const hasHeader = (headers: readonly [string, string][], name: string): boolean => {
  const lower = name.toLowerCase();
  return headers.some(([key]) => key.toLowerCase() === lower);
};

const toHeaderEntries = (headers?: Readonly<Record<string, string>>): [string, string][] =>
  headers === undefined ? [] : Object.entries(headers);

const escapeParam = (value: string): string =>
  value.replaceAll("\r", "%0D").replaceAll("\n", "%0A").replaceAll('"', "%22");

const randomBoundary = (): string => {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `----BetterJudgeBoundary${hex}`;
};

const concatChunks = (chunks: readonly Uint8Array[]): ArrayBuffer => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output.buffer;
};

const readBlobBytes = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const response = new Response(blob);
  return new Uint8Array(await response.arrayBuffer());
};

const encodeFormEntry = async (
  boundary: string,
  name: string,
  value: FormDataEntryValue,
): Promise<Uint8Array[]> => {
  if (typeof value === "string") {
    const header = `--${boundary}\r\nContent-Disposition: form-data; name="${escapeParam(name)}"\r\n\r\n`;
    return [encoder.encode(header), encoder.encode(value), encoder.encode("\r\n")];
  }
  const filename = "name" in value && typeof value.name === "string" ? value.name : "blob";
  const contentType = value.type === "" ? "application/octet-stream" : value.type;
  const header =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${escapeParam(name)}"; filename="${escapeParam(filename)}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`;
  return [encoder.encode(header), await readBlobBytes(value), encoder.encode("\r\n")];
};

const serializeFormData = async (
  body: FormData,
): Promise<{ readonly buffer: ArrayBuffer; readonly contentType: string }> => {
  const boundary = randomBoundary();
  const chunks: Uint8Array[] = [];
  for (const [name, value] of body) {
    chunks.push(...(await encodeFormEntry(boundary, name, value)));
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`));
  return {
    buffer: concatChunks(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
};

const serializeBody = async (
  body: FormData | undefined | URLSearchParams,
): Promise<{ readonly buffer: ArrayBuffer | null; readonly contentType: null | string }> => {
  if (body === undefined) {
    return { buffer: null, contentType: null };
  }
  if (body instanceof URLSearchParams) {
    const encoded = encoder.encode(body.toString());
    const copy = new Uint8Array(encoded.byteLength);
    copy.set(encoded);
    return {
      buffer: copy.buffer,
      contentType: "application/x-www-form-urlencoded;charset=UTF-8",
    };
  }
  return await serializeFormData(body);
};

export const serializeRequest = async (request: HttpRequest): Promise<SerializedRequest> => {
  const origin = parseRequestOrigin(request.url);
  const headers = toHeaderEntries(request.headers);
  const { buffer, contentType } = await serializeBody(request.body);
  if (contentType !== null && contentType !== "" && !hasHeader(headers, "content-type")) {
    headers.push(["Content-Type", contentType]);
  }
  return {
    origin,
    method: request.method,
    ...(request.isReadOnly === true && { isReadOnly: true }),
    url: request.url,
    headers,
    body: buffer,
  };
};

export type ResponseReadGuard = {
  readonly checkActive: () => void;
};

export const createDeadlineGuard = ({
  deadlineAt,
  timeoutMs,
  signal,
  canRetry = true,
}: {
  readonly deadlineAt: number;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal | undefined;
  readonly canRetry?: boolean;
}): ResponseReadGuard => ({
  checkActive: () => {
    if (signal?.aborted === true) {
      throw createAbortError();
    }
    if (Date.now() >= deadlineAt) {
      throw providerError({ kind: "timeout", retryable: canRetry }, "response read timed out", {
        timeoutMs,
      });
    }
  },
});

const buildHeaders = (entries: readonly [string, string][]): Headers => {
  const headers = new Headers();
  for (const [name, value] of entries) {
    try {
      headers.append(name, value);
    } catch {
      // Skip malformed response header names/values instead of failing the response.
    }
  }
  return headers;
};

export type ResponsePayload = {
  readonly status: number;
  readonly url: string;
  readonly headers: readonly [string, string][];
  readonly body: ArrayBuffer;
};

const readGuarded = <T>(guard: ResponseReadGuard, read: () => T): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    try {
      guard.checkActive();
      resolve(read());
    } catch (error) {
      reject(
        error instanceof Error || error instanceof DOMException
          ? error
          : new Error("Response read failed"),
      );
    }
  });

export const createHttpResponse = (
  payload: ResponsePayload,
  guard: ResponseReadGuard,
): HttpResponse => {
  const headers = buildHeaders(payload.headers);
  const safeUrl = sanitizeHttpUrl(payload.url, payload.url);
  const bytes = (): Promise<Uint8Array> =>
    readGuarded(guard, () => {
      const copy = new Uint8Array(payload.body.byteLength);
      copy.set(new Uint8Array(payload.body));
      return copy;
    });
  const text = (): Promise<string> =>
    readGuarded(guard, () => new TextDecoder().decode(payload.body));
  return {
    status: payload.status,
    url: safeUrl,
    headers,
    text,
    bytes,
  };
};
