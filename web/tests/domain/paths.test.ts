import { describe, expect, it } from "vitest";

import {
  currentMarkdownUrl,
  isContestsPath,
  isDocumentPath,
  isOtherPage,
} from "#web/domain/paths.ts";

describe("isDocumentPath", () => {
  it.each([
    ["/", false],
    ["/algebra", false],
    ["/algebra/theory", true],
    ["/algebra/program", true],
    ["/algebra/kr1", true],
    ["/calculus/colloq1", true],
    ["/algebra/04_sep23_determinant_properties", true],
    ["/extra/vvpi", false],
    ["/extra/vvpi/04_dec16_seminar", true],
  ])("%s → %s", (pathname, expected) => {
    expect(isDocumentPath(pathname)).toBe(expected);
  });
});

describe("isOtherPage", () => {
  it.each([
    ["/algebra", "/algebra", false],
    ["/algebra", "/algebra/", false],
    ["/", "", false],
    ["/algebra", "/algebra/theory", true],
    ["/algebra/theory", "/", true],
  ])("%s → %s: %s", (from, to, isOther) => {
    expect(isOtherPage(from, to)).toBe(isOther);
  });
});

describe("currentMarkdownUrl", () => {
  it.each([
    ["https://x.test", "/", "/", "https://x.test/index.md"],
    [
      "https://x.test",
      "/",
      "/algebra/02_sep09_gauss_method",
      "https://x.test/algebra/02_sep09_gauss_method.md",
    ],
    ["https://x.test", "/", "/algebra/theory/", "https://x.test/algebra/theory.md"],
    ["https://x.test", "/", "/algebra", "https://x.test/algebra.md"],
    ["https://x.test", "/repo/", "/", "https://x.test/repo/index.md"],
    ["https://x.test", "/repo/", "/calculus/kr1/", "https://x.test/repo/calculus/kr1.md"],
    ["https://x.test", "/repo", "/calculus/kr1", "https://x.test/repo/calculus/kr1.md"],
  ])("%s + base %s + %s → %s", (...row) => {
    const [origin, base, pathname, expected] = row;
    expect(currentMarkdownUrl(origin, base, pathname)).toBe(expected);
  });
});

describe("isContestsPath", () => {
  it.each([
    ["/ejudge", true],
    ["/ejudge/", true],
    ["/ejudge/contests/1/runs", true],
    ["/ejudge/login", true],
    ["/", false],
    ["/aiya/", false],
    ["/algebra/theory", false],
    ["/ejudgement", false],
  ])("%s → %s", (pathname, expected) => {
    expect(isContestsPath(pathname)).toBe(expected);
  });
});
