import { settled } from "../promises";
import { isNonEmpty } from "../text";

export const MAX_CHAT_BODY_BYTES = 40_960;

export async function readBoundedText(
  request: Request | Response,
  maxBytes: number,
): Promise<null | { text: string; bytes: number }> {
  const cl = Number(request.headers.get("Content-Length") ?? "0");
  if (cl > maxBytes) {
    void settled(request.body?.cancel());
    return null;
  }
  if (request.body === null) {
    return { text: "", bytes: 0 };
  }
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        void settled(reader.cancel());
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return { text, bytes: total };
}

export async function readBoundedJson(
  request: Request,
  maxBytes = 32_768,
): Promise<null | Record<string, unknown>> {
  const body = await readBoundedText(request, maxBytes);
  if (body === null) {
    return null;
  }
  const { text } = body;
  if (!isNonEmpty(text.trim())) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
