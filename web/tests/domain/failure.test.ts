import { expect, it } from "vitest";
import { z } from "zod";

import { asError, failureDetail, isNetworkFailure } from "#web/domain/failure.ts";

it.each([
  [new Error("HTTP 500"), "HTTP 500"],
  [z.string().safeParse(1).error, "данные в неизвестном формате"],
  [new DOMException("", "DataCloneError"), "DataCloneError"],
  ["reason", "reason"],
])("names the technical reason of %s", (reason, detail) => {
  expect(failureDetail(reason)).toBe(detail);
  expect(asError(reason)).toBeInstanceOf(Error);
});

it("tells a request without an answer from an answer that cannot be used", () => {
  expect(isNetworkFailure(new TypeError("Failed to fetch"))).toBe(true);
  expect(isNetworkFailure(new DOMException("timed out", "TimeoutError"))).toBe(true);
  expect(isNetworkFailure(new Error("HTTP 404"))).toBe(false);
});
