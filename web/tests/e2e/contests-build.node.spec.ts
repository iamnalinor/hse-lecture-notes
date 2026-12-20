/* eslint-disable security/detect-non-literal-fs-filename -- reads the build output under dist/ */
import { expect, test } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../../dist", import.meta.url));
const hasDist = existsSync(path.join(DIST, "offline-manifest.json"));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(path.join(dir, entry.name)) : path.join(dir, entry.name),
  );

test.describe("the production build (needs `bun run build` first)", () => {
  test.beforeEach(() => {
    if (!hasDist) {
      throw new Error("dist/ is missing: run `bun run build`");
    }
  });

  test("copies unmodified stock libcurl.js runtime assets under the 25 MiB hosting limit", () => {
    const require = createRequire(path.join(import.meta.dirname, "../../package.json"));
    const sourceDir = path.dirname(require.resolve("libcurl.js"));
    const publicDir = path.resolve(import.meta.dirname, "../../public/bj/curl");
    for (const filename of ["libcurl.mjs", "libcurl.wasm", "LICENSE"]) {
      const source = readFileSync(path.join(sourceDir, filename));
      const copied = readFileSync(path.join(publicDir, filename));
      const info = statSync(path.join(publicDir, filename));
      expect(info.size).toBeGreaterThan(0);
      expect(info.size).toBeLessThan(25 * 1024 * 1024);
      expect(copied.equals(source)).toBe(true);
    }
  });

  test("ships the catalog shell in both the direct response and the worker fallback", () => {
    const shell = readFileSync(path.join(DIST, "shell.html"), "utf8");
    expect(readFileSync(path.join(DIST, "ejudge/index.html"), "utf8")).toBe(shell);
    expect(shell).toContain('data-header-mode="contests"');
    expect(shell).toContain("data-contest-entry-row");
    expect(shell).toContain("data-contest-entry-login");
    expect(readFileSync(path.join(DIST, "ejudge/login/index.html"), "utf8")).not.toContain(
      'data-judge-catalog-shell=""',
    );
  });

  test("keeps Better Judge out of the first download", () => {
    const manifest = JSON.parse(readFileSync(path.join(DIST, "offline-manifest.json"), "utf8")) as {
      precache: string[];
    };
    expect(manifest.precache.filter((file) => file.startsWith("assets/bj/"))).toEqual([]);
  });

  test("has no local eJudge address: the origin override is dev-only", () => {
    const leaks = files(path.join(DIST, "assets")).filter(
      (file) => /\.(?:js|css)$/u.test(file) && readFileSync(file, "utf8").includes("lvh.me"),
    );
    expect(leaks).toEqual([]);
  });
});

/* eslint-enable security/detect-non-literal-fs-filename -- end of the dist/ reads */
