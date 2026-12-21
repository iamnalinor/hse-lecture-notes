import { expect, test } from "bun:test";

import { readBoundedJson } from "../../src/http/request-json";

test("JSON limit counts bytes across chunks, cancels oversized bodies and accepts exact UTF-8 boundary", async () => {
  const bytes = new TextEncoder().encode('{"text":"я"}');
  const makeRequest = (onCancel: () => void, close: boolean) =>
    new Request("https://test.invalid", {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          for (const byte of bytes) {
            controller.enqueue(Uint8Array.of(byte));
          }
          if (close) {
            controller.close();
          }
        },
        cancel: onCancel,
      }),
    });
  let cancelled = false;
  expect(
    await readBoundedJson(
      makeRequest(() => {
        cancelled = true;
      }, false),
      bytes.length - 1,
    ),
  ).toBeNull();
  expect(cancelled).toBe(true);
  expect(
    await readBoundedJson(
      makeRequest(() => {}, true),
      bytes.length,
    ),
  ).toEqual({ text: "я" });
});
