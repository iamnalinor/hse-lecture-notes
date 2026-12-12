import { describe, expect, it } from "vitest";

import {
  type CachedHashes,
  cacheNames,
  contentHash,
  countSavedDocs,
  fileWeight,
  isDocFresh,
  isPrecached,
  isRunnerEntry,
  knownPages,
  missingDocFiles,
  type OfflineManifest,
  pageOf,
  stalePaths,
} from "#web/domain/offline.ts";

const MANIFEST: OfflineManifest = {
  docs: [
    { files: ["data/a/01/fragment.html", "data/a/01/meta.json"], id: "a/01", kind: "notes" },
    { files: ["data/a/02/fragment.html", "data/a/02/meta.json"], id: "a/02", kind: "notes" },
  ],
  files: {
    "data/a/01/fragment.html": "h1",
    "data/a/01/meta.json": "m1",
    "data/a/02/fragment.html": "h2",
    "data/a/02/meta.json": "m2",
    "index.html": "i",
  },
  precache: ["index.html"],
  sizes: {
    "data/a/01/fragment.html": 100,
    "data/a/01/meta.json": 10,
    "data/a/02/fragment.html": 200,
    "data/a/02/meta.json": 20,
  },
  version: "v",
};

const cached = (entries: Record<string, string>): CachedHashes => new Map(Object.entries(entries));

describe("offline documents", () => {
  it("includes legal documents and counts only current copies", () => {
    const state = cached({
      "data/a/01/fragment.html": "h1",
      "data/a/01/meta.json": "m1",
      "data/a/02/fragment.html": "old",
      "data/a/02/meta.json": "m2",
    });
    const docs = MANIFEST.docs.map((doc) =>
      doc.id === "a/02" ? { ...doc, kind: "legal" as const } : doc,
    );
    expect(countSavedDocs({ ...MANIFEST, docs }, state)).toEqual({
      missingBytes: 200,
      saved: 1,
      total: 2,
    });
  });

  it("weighs files by size, or equally without sizes", () => {
    const { sizes: _sizes, ...withoutSizes } = MANIFEST;
    expect(fileWeight(MANIFEST, "data/a/02/fragment.html")).toBe(200);
    expect(fileWeight(withoutSizes, "data/a/02/fragment.html")).toBe(1);
  });

  it("leaves the size unknown for a manifest without sizes", () => {
    const { sizes: _sizes, ...withoutSizes } = MANIFEST;
    expect(countSavedDocs(withoutSizes, cached({})).missingBytes).toBeUndefined();
  });

  it("treats a half-saved document as not saved", () => {
    const [doc] = MANIFEST.docs;
    const state = cached({ "data/a/01/fragment.html": "h1" });
    expect(doc !== undefined && isDocFresh(MANIFEST, state, doc)).toBe(false);
  });

  it("lists the files to download for everything", () => {
    const state = cached({ "data/a/01/fragment.html": "h1", "data/a/01/meta.json": "m1" });
    expect(missingDocFiles(MANIFEST, state)).toEqual([
      "data/a/02/fragment.html",
      "data/a/02/meta.json",
    ]);
  });
});

describe("cache invalidation", () => {
  it("drops changed and removed files and keeps unchanged ones", () => {
    const state = cached({
      "assets/old.js": "x",
      "data/a/01/fragment.html": "h1",
      "data/a/02/meta.json": "changed",
      "index.html": "i",
      "index.html?content=i": "i",
      "index.html?content=old": "old",
    });
    expect(stalePaths(MANIFEST, state)).toEqual([
      "assets/old.js",
      "data/a/02/meta.json",
      "index.html?content=old",
    ]);
  });
});

describe("contentHash", () => {
  it("is a stable short SHA-256", async () => {
    const hash = await contentHash(new TextEncoder().encode("abc"));
    expect(hash).toBe("ba7816bf8f01cfea");
  });
});

describe("knownPages", () => {
  it("lists the home page, the courses and every document", () => {
    expect([...knownPages(MANIFEST)].toSorted((a, b) => a.localeCompare(b))).toStrictEqual([
      "",
      "a",
      "a/01",
      "a/02",
      "index.html",
    ]);
  });
});

describe("pageOf", () => {
  it.each([
    ["/", "/", ""],
    ["/base/", "/base/", ""],
    ["/base/", "/base/a/01", "a/01"],
    ["/base/", "/base/a/theory/", "a/theory"],
    ["/", "/a/", "a"],
  ])("scope %s, path %s → %s", (scope, pathname, page) => {
    expect(pageOf(scope, pathname)).toBe(page);
  });
});

it("keeps persistent caches and staging cleanup separate for overlapping registration scopes", () => {
  const scopes = ["/", "/pr-45/", "/pr-45/nested/", "/pr-450/"].map((scope) => cacheNames(scope));
  expect(new Set(scopes.map(({ main }) => main)).size).toBe(scopes.length);
  for (const own of scopes) {
    const candidates = scopes.map(({ stagePrefix }) => `${stagePrefix}same-version`);
    expect(candidates.filter((name) => name.startsWith(own.stagePrefix))).toEqual([
      `${own.stagePrefix}same-version`,
    ]);
  }
});

describe("isPrecached", () => {
  it.each([
    ["index.html", true],
    ["assets/index-AbC123.js", true],
    ["assets/runtime-AbC123.css", true],
    ["data/courses.json", true],
    ["assets/bj/layout-AbC123.js", false],
    ["assets/bj/editor-AbC123.css", false],
    ["assets/bj/worker-AbC123.js", false],
    ["bj/runner/native.json", false],
    ["bj/curl/libcurl.wasm", false],
    ["data/algebra/01/fragment.html", false],
  ])("%s → %s", (file, expected) => {
    expect(isPrecached(file)).toBe(expected);
  });
});

describe("isRunnerEntry", () => {
  it.each([
    ["/base/", "/base/bj/runner/native.json", true],
    ["/base/", "/base/bj/runner/python.json", true],
    ["/", "/bj/runner/sandbox.html", true],
    ["/", "/bj/runner/native.clang.wasm.44ff9b2d2cf99595.gz", false],
    ["/", "/bj/curl/libcurl.mjs", false],
    ["/", "/data/courses.json", false],
  ])("%s %s → %s", (scope, pathname, expected) => {
    expect(isRunnerEntry(scope, pathname)).toBe(expected);
  });
});
