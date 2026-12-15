import { expect, it } from "vitest";

import { retryAfterHint } from "#web/features/contests/retry-after.ts";

const now = Date.UTC(2026, 11, 13, 12, 0, 0);

it.each([
  [429, "30", "Повторить через 30 с"],
  [429, "Sun, 13 Dec 2026 12:00:45 GMT", "Повторить через 45 с"],
  [429, "Sun, 13 Dec 2026 11:59:30 GMT", undefined],
  [429, "0", undefined],
  [429, "blocked", undefined],
  [429, undefined, undefined],
  [503, "30", undefined],
] as const)(
  "describes a valid future server wait for HTTP %i with header %j",
  (status, header, hint) => {
    const headers = new Headers(header === undefined ? {} : { "Retry-After": header });
    expect(retryAfterHint({ headers, status }, now)).toBe(hint);
  },
);
