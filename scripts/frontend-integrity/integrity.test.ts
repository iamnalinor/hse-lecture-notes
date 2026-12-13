import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

import { addSubresourceIntegrity } from "../../web/scripts/subresource-integrity.ts";
import { writeChecksums } from "../../web/scripts/build-integrity.ts";
import { parseChecksums, siteChecks } from "./checksums.ts";

async function withBuild(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "hln-integrity-"));
  try {
    for (const [file, contents] of Object.entries({
      "index.html": "<html></html>",
      "404.html": "<html>Missing</html>",
      "ejudge/index.html": "<html>Judge</html>",
      "ejudge/login/index.html": "<html>Login</html>",
      "data/курс #1/fragment.html": "<p>Lesson</p>",
      "assets/main.js": "import('./lazy.js')",
      "assets/lazy.js": "export default 1",
      "assets/worker.js": "self.onmessage = () => {}",
      "assets/main.css": "body {}",
      "bj/runner/sandbox.html": "<html>Sandbox</html>",
      "bj/runner/part.gz": "bytes",
      "bj/curl/libcurl.mjs": "export default 1",
      "bj/curl/libcurl.wasm": "wasm",
      "sw.js": "self.onfetch = () => {}",
      "offline-manifest.json": "{}",
      "version.json": "{}",
      "build-info.json": "{}",
      "better-judge.sigstore.jsonl": "{}",
      "notes.pdf": "PDF",
    })) {
      await Bun.write(join(dir, file), contents);
    }
    await run(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

test("pins scripts, CSS, modulepreloads and dynamic modules before CSP", async () => {
  await withBuild(async (dir) => {
    const html =
      '<head><meta charset="utf-8" /><script type="module" src="/demo/assets/main.js"></script><link rel="modulepreload" href="/demo/assets/lazy.js"><link rel="stylesheet" href="/demo/assets/main.css"><script src="https://example.com/a.js"></script></head>';
    const result = await addSubresourceIntegrity(html, pathToFileURL(dir + "/"), "/demo/");
    const digest = createHash("sha384").update("import('./lazy.js')").digest("base64");
    expect(result).toContain(`integrity="sha384-${digest}"`);
    expect(result).toContain('"/demo/assets/lazy.js":"sha384-');
    expect(result.indexOf('type="importmap"')).toBeLessThan(result.indexOf('type="module"'));
    expect(result).toContain('<script src="https://example.com/a.js"></script>');
    await expect(
      addSubresourceIntegrity(
        html.replace("main.css", "absent.css"),
        pathToFileURL(dir + "/"),
        "/demo/",
      ),
    ).rejects.toThrow("absent.css");
  });
});

test("seals the final dist, including fragments, worker, sandbox and compressed runner resources", async () => {
  await withBuild(async (dir) => {
    await writeChecksums(dir);
    const list = await Bun.file(join(dir, "SHA256SUMS")).text();
    const entries = parseChecksums(list);
    expect(entries.has("SHA256SUMS")).toBe(false);
    expect(entries.has("notes.pdf")).toBe(false);
    for (const file of [
      "assets/worker.js",
      "bj/runner/part.gz",
      "bj/curl/libcurl.wasm",
      "sw.js",
      "bj/runner/sandbox.html",
    ]) {
      expect(entries.has(file)).toBe(true);
    }
    const checks = siteChecks(entries);
    expect(checks.some(({ path, status }) => path === "/ejudge/login/" && status === 200)).toBe(
      true,
    );
    expect(
      checks.some(
        ({ path, status }) => path === "/ejudge/__integrity_missing__/" && status === 404,
      ),
    ).toBe(true);
    expect(
      checks.some(({ path }) => path === "/data/%D0%BA%D1%83%D1%80%D1%81%20%231/fragment.html"),
    ).toBe(true);
    expect(
      Bun.spawnSync(["sha256sum", "--check", "--strict", "SHA256SUMS"], { cwd: dir }).exitCode,
    ).toBe(0);
    await Bun.write(join(dir, "sw.js"), "modified");
    expect(
      Bun.spawnSync(["sha256sum", "--check", "--strict", "SHA256SUMS"], { cwd: dir }).exitCode,
    ).not.toBe(0);
  });
});

test("refuses an unclassified output instead of dropping possible code", async () => {
  await withBuild(async (dir) => {
    await mkdir(join(dir, "unexpected"));
    await Bun.write(join(dir, "unexpected/module"), "export default 42");
    await expect(writeChecksums(dir)).rejects.toThrow("unexpected/module");
  });
});

test("rejects duplicated, escaped and non-canonical paths", () => {
  const digest = "a".repeat(64);
  for (const list of [
    `${digest}  index.html\n${digest}  index.html\n`,
    `${digest}  ../index.html\n`,
    `${digest}  asset\\main.js\n`,
    `${digest}  //example.com/a.js\n`,
  ]) {
    expect(() => parseChecksums(list)).toThrow();
  }
});

test("requires every mandatory production output even when the list parses", async () => {
  await withBuild(async (dir) => {
    await rm(join(dir, "sw.js"));
    await writeChecksums(dir);
    const entries = parseChecksums(await Bun.file(join(dir, "SHA256SUMS")).text());
    expect(() => siteChecks(entries)).toThrow("Required checksum is missing: sw.js");
  });
});
