import { expect, test } from "bun:test";

import { readBoundedJson } from "../../src/http/request-json";

test("JSON limit counts bytes across chunks, cancels oversized bodies and accepts exact UTF-8 boundary", async () => {
  const bytes = new TextEncoder().encode('{"text":"я"}');
  const makeRequest = (onCancel: () => void, shouldClose: boolean) =>
    new Request("https://test.invalid", {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          for (const byte of bytes) {
            controller.enqueue(Uint8Array.of(byte));
          }
          if (shouldClose) {
            controller.close();
          }
        },
        cancel: onCancel,
      }),
    });
  let wasCancelled = false;
  expect(
    await readBoundedJson(
      makeRequest(() => {
        wasCancelled = true;
      }, false),
      bytes.length - 1,
    ),
  ).toBeNull();
  expect(wasCancelled).toBe(true);
  expect(
    await readBoundedJson(
      makeRequest(() => undefined, true),
      bytes.length,
    ),
  ).toEqual({ text: "я" });
});
