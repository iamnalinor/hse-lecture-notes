import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { writeChecksums } from "../../../scripts/build-integrity.ts";
import { shellPolicy } from "../../../scripts/content-security-policy.ts";
import { assertInertDocument } from "../../../scripts/inert-documents.ts";
import { parseChecksums, siteChecks } from "../../../scripts/integrity/checksums.ts";
import { checkFile, entryRereads, type Validator } from "../../../scripts/integrity/site-fetch.ts";
import { addSubresourceIntegrity } from "../../../scripts/subresource-integrity.ts";
import { FRAGMENT_HEAD } from "../../../src/domain/fragment-policy.ts";
import { rejectionMessage } from "../../support/rejection-message.ts";

const hash = `'sha256-${"A".repeat(43)}='`;
const meta = (policy: string) => `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
const csp = meta(shellPolicy([hash]));
const sandbox = meta(
  `default-src 'none'; script-src ${hash} 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'`,
);

const check = (text: string, file = "index.html") => {
  assertInertDocument(file, Buffer.from(text));
};
test("CSP must take effect in the parsed head and match the document policy", () => {
  for (const html of [
    "<head></head>",
    `<body>${csp}`,
    `<head></head>${csp}`,
    `<p>${csp}`,
    `text${csp}`,
    `<!-- ${csp} -->`,
    `<template>${csp}</template>`,
    `<script></script>${csp}`,
    meta(""),
    meta("hello"),
    meta("default-src *"),
    csp.replace("object-src 'none'", "object-src *"),
  ]) {
    expect(() => {
      check(html);
    }).toThrow("CSP");
  }
  check(`<!doctype html><html><HEAD><meta charset=utf-8>${csp}<title>x</title></HEAD>`);
  check(`${FRAGMENT_HEAD}<p>x</p>`, "data/x/fragment.html");
  check(`<!doctype html><meta charset=utf-8>${sandbox}<script></script>`, "bj/runner/sandbox.html");
  expect(() => {
    check(csp, "data/x/fragment.html");
  }).toThrow("CSP");
  expect(() => {
    check(csp, "bj/runner/sandbox.html");
  }).toThrow("CSP");
});

async function withBuild(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "hln-integrity-"));
  try {
    const outputs = {
      "index.html": `${csp}<html></html>`,
      "404.html": `${csp}<html>Missing</html>`,
      "ejudge/index.html": `${csp}<html>Judge</html>`,
      "ejudge/login/index.html": `${csp}<html>Login</html>`,
      "data/курс #1/fragment.html": `${FRAGMENT_HEAD}<p>Lesson</p>`,
      "assets/main.js": "import('./lazy.js')",
      "assets/lazy.js": "export default 1",
      "assets/worker.js": "self.onmessage = () => {}",
      "assets/main.css": "body {}",
      "bj/runner/sandbox.html": `${sandbox}<html>Sandbox</html>`,
      "bj/runner/part.gz": "bytes",
      "bj/curl/libcurl.mjs": "export default 1",
      "bj/curl/libcurl.wasm": "wasm",
      "sw.js": "self.onfetch = () => {}",
      "offline-manifest.json": "{}",
      "version.json": "{}",
      "build-info.json": "{}",
      "better-judge.sigstore.jsonl": "{}",
      "notes.pdf": "PDF",
    };
    for (const [file, contents] of Object.entries(outputs)) {
      await Bun.write(path.join(dir, file), contents);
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
    const result = await addSubresourceIntegrity(html, pathToFileURL(`${dir}/`), "/demo/");
    const digest = createHash("sha384").update("import('./lazy.js')").digest("base64");
    expect(result).toContain(`integrity="sha384-${digest}"`);
    expect(result).toContain('"/demo/assets/lazy.js":"sha384-');
    expect(result.indexOf('type="importmap"')).toBeLessThan(result.indexOf('type="module"'));
    expect(result).toContain('<script src="https://example.com/a.js"></script>');
    const missingCss = await rejectionMessage(
      addSubresourceIntegrity(
        html.replace("main.css", "absent.css"),
        pathToFileURL(`${dir}/`),
        "/demo/",
      ),
    );
    expect(missingCss).toContain("absent.css");
  });
});

test("verifies the published build over HTTP, revalidates it and detects replacements", async () => {
  await withBuild(async (dir) => {
    await writeChecksums(dir);
    const entries = parseChecksums(await Bun.file(path.join(dir, "SHA256SUMS")).text());
    expect(entries.has("SHA256SUMS")).toBe(false);
    expect(
      Bun.spawnSync(["sha256sum", "--check", "--strict", "SHA256SUMS"], { cwd: dir }).exitCode,
    ).toBe(0);
    const checks = siteChecks(entries);
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const pathname = decodeURIComponent(new URL(request.url).pathname);
        const file = Bun.file(
          path.join(dir, pathname.endsWith("/") ? `${pathname}index.html` : pathname),
        );
        if (!(await file.exists())) {
          return new Response(Bun.file(path.join(dir, "404.html")), { status: 404 });
        }
        const bytes = await file.arrayBuffer();
        const etag = `"${Bun.SHA256.hash(bytes, "hex")}"`;
        return request.headers.get("If-None-Match") === etag
          ? new Response(null, { status: 304, headers: { etag } })
          : new Response(bytes, { headers: { etag } });
      },
    });
    try {
      const origin = server.url.origin;
      const previous: Record<string, Validator> = {};
      for (const check of checks) {
        const { validator } = await checkFile(origin, check, {});
        if (validator !== undefined) {
          previous[check.path] = validator;
        }
      }
      const reread = entryRereads(checks, previous);
      const full: string[] = [];
      for (const check of checks) {
        const { status } = await checkFile(origin, check, {
          previous: previous[check.path],
          reread: reread.has(check.path),
        });
        if (status !== 304) {
          full.push(check.path);
        }
      }
      expect(full.toSorted((a, b) => a.localeCompare(b))).toEqual(
        [
          "/",
          "/index.html",
          "/ejudge/",
          "/ejudge/index.html",
          "/ejudge/login/",
          "/ejudge/login/index.html",
          "/sw.js",
          "/__integrity_missing__/",
          "/ejudge/__integrity_missing__/",
        ].toSorted((a, b) => a.localeCompare(b)),
      );
      for (const file of [
        "notes.pdf",
        "assets/worker.js",
        "bj/runner/part.gz",
        "bj/curl/libcurl.wasm",
        "sw.js",
        "bj/runner/sandbox.html",
        "data/курс #1/fragment.html",
      ]) {
        const check = checks.find((item) => item.file === file);
        if (check === undefined) {
          throw new Error(`Missing check for ${file}`);
        }
        await Bun.write(path.join(dir, file), "modified");
        const changedFile = await rejectionMessage(
          checkFile(origin, check, {
            previous: previous[check.path],
            reread: reread.has(check.path),
          }),
        );
        expect(changedFile).toContain(`expected ${check.digest}`);
      }
      expect(
        Bun.spawnSync(["sha256sum", "--check", "--strict", "SHA256SUMS"], { cwd: dir }).exitCode,
      ).not.toBe(0);
    } finally {
      await server.stop(true);
    }
  });
});

test("seals every output, not only code by extension", async () => {
  const files = ["fig/a.svg", "sitemap.xml", "data/x.json", "a.md", "bj/curl/LICENSE"];
  await withBuild(async (dir) => {
    await Bun.write(path.join(dir, "fig/a.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await Bun.write(
      path.join(dir, "sitemap.xml"),
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>',
    );
    for (const file of ["data/x.json", "a.md", "bj/curl/LICENSE"]) {
      await Bun.write(path.join(dir, file), "text");
    }
    await writeChecksums(dir);
    const entries = parseChecksums(await Bun.file(path.join(dir, "SHA256SUMS")).text());
    for (const file of files) {
      expect(entries.has(file)).toBe(true);
    }
  });
});

test("refuses outputs a browser could run as a document outside the CSP", async () => {
  for (const [file, contents] of [
    ["unexpected/module", "export default 42"],
    ["feed.rss", '<x:script xmlns:x="http://www.w3.org/1999/xhtml">alert(1)</x:script>'],
    ["page.xhtml", "<html/>"],
    ["data/x/page.html", "<script>alert(1)</script>"],
    [
      "data/x/late.html",
      '<p>x</p><script>1</script><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">',
    ],
    ["fig/a.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["fig/b.svg", '<svg xmlns="http://www.w3.org/2000/svg"><svg:script href="x.js"/></svg>'],
    ["fig/c.svg", '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>'],
    ["fig/d.svg", '<svg xmlns="http://www.w3.org/2000/svg"><rect onload="alert(1)"/></svg>'],
    ["fig/e.svg", '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"/></svg>'],
    [
      "fig/f.svg",
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.com/s.svg#a"/></svg>',
    ],
    ["fig/g.svg", '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>'],
    [
      "fig/h.svg",
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:h="http&#58;//www.w3.org/1999/xhtml"><h:form action="&#106;avascript:alert(1)"><h:button/></h:form></svg>',
    ],
    [
      "fig/i.svg",
      '<?xml version="1.0" encoding="ISO-2022-JP"?><svg xmlns="http://www.w3.org/2000/svg"><scr\u{1B}(Bipt>alert(1)</script></svg>',
    ],
    ["fig/j.svg", '<svg xmlns="http://www.w3.org/2000/svg"><![CDATA[x]]></svg>'],
    [
      "fig/k.svg",
      '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(//e.x)</style></svg>',
    ],
    ["page.xml", '<?xml-stylesheet href="x.xsl" type="text/xsl"?><urlset/>'],
  ] as const) {
    await withBuild(async (dir) => {
      await Bun.write(path.join(dir, file), contents);
      expect(await rejectionMessage(writeChecksums(dir))).toContain(file);
    });
  }
});

test("refuses SVG bytes that are not UTF-8", async () => {
  await withBuild(async (dir) => {
    await Bun.write(
      path.join(dir, "fig/a.svg"),
      new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0xff, 0x3e]), // "<svg\xff>"
    );
    expect(await rejectionMessage(writeChecksums(dir))).toContain("fig/a.svg");
  });
});

test("accepts ordinary TikZ output, favicons, shells, fragments and the sitemap", async () => {
  await withBuild(async (dir) => {
    await Bun.write(
      path.join(dir, "fig/ok.svg"),
      `<?xml version='1.0' encoding='UTF-8'?>
<!-- This file was generated by dvisvgm 3.6 -->
<svg version='1.1' xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' width='2pt' height='2pt' viewBox='0 0 2 2'>
<defs><clipPath id='c'><path d='M0 0'/></clipPath><path id='g1' d='M0 0'/></defs>
<g stroke='#000' fill='none' clip-path='url(#c)'><use x='1' y='1' xlink:href='#g1'/><rect x='0' y='0' width='1' height='1' rx='0.1'/></g>
</svg>`,
    );
    await Bun.write(
      path.join(dir, "sitemap.xml"),
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://hse.nalinor.dev/?a=1&amp;b=2</loc><lastmod>2026-12-17T11:49:21+03:00</lastmod></url>\n</urlset>\n',
    );
    await Bun.write(path.join(dir, "data/x/fragment.html"), `${FRAGMENT_HEAD}<p>x</p>`);
    await Bun.write(
      path.join(dir, "algebra/index.html"),
      `<!doctype html><html><head><meta charset="utf-8" />${csp}<script>1</script></head></html>`,
    );
    expect(await writeChecksums(dir)).toBeGreaterThan(0);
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
    await rm(path.join(dir, "sw.js"));
    await writeChecksums(dir);
    const entries = parseChecksums(await Bun.file(path.join(dir, "SHA256SUMS")).text());
    expect(() => siteChecks(entries)).toThrow("Required checksum is missing: sw.js");
  });
});
