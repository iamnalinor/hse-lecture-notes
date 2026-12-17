/**
After `vite build`: hashes everything in dist/, writes `dist/offline-manifest.json` and bundles the
service worker (`sw/service-worker.ts` → `dist/sw.js`) with the manifest's version inlined.
Lecture notes, theory, the course program, glossaries and preps become documents that are cached on first open; the shell and
the shared data (catalog, label index, macros) are precached. PDFs stay network-only.
*/
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { offlineDocKind } from "../src/domain/offline-kind.ts";
import {
  contentHash,
  isPrecached,
  MANIFEST_PATH,
  type OfflineDoc,
  type OfflineDocKind,
  type OfflineManifest,
} from "../src/domain/offline.ts";
import { formatSize } from "../src/domain/text.ts";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const WORKER = fileURLToPath(new URL("../sw/service-worker.ts", import.meta.url));

// The crawler files (spa-fallback.ts) and the link preview pictures (og/) are never read by the app.
const SKIPPED = new Set([
  "404.html",
  "llms.txt",
  "robots.txt",
  "sitemap.xml",
  "sw.js",
  // changes with every build: in the manifest it would make every deploy an update of the shell
  "version.json",
  MANIFEST_PATH,
]);
// data/<course>/<doc>/… (a lecture, the theory, the program, a prep); a note outside the catalog
// lives in data/extra/<course>/<doc>/, and `extra/<course>` is its course, as in its page path.
const DOC_FILE = /^data\/(?<course>extra\/[^/]+|[^/]+)\/(?<doc>[^/]+)\/.+$/u;

const encode = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

const allFiles = async (): Promise<string[]> => {
  const entries = await readdir(DIST, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(DIST, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    )
    .filter(
      (file) =>
        !SKIPPED.has(file) &&
        !file.startsWith("bj/") &&
        !file.startsWith("pdf/") &&
        // Third-party scripts load online only.
        !file.startsWith("vendor/") &&
        !file.startsWith("og/"),
    )
    .toSorted((a, b) => a.localeCompare(b));
};

const docsOf = (paths: readonly string[]): OfflineDoc[] => {
  const byId = new Map<string, { files: string[]; kind: OfflineDocKind }>();
  for (const file of paths) {
    const groups = DOC_FILE.exec(file)?.groups;
    const doc = groups?.["doc"];
    if (doc === undefined || groups?.["course"] === undefined) {
      continue;
    }
    const id = `${groups["course"]}/${doc}`;
    const entry = byId.get(id) ?? { files: [], kind: offlineDocKind(doc, groups["course"]) };
    entry.files.push(file);
    byId.set(id, entry);
  }
  return [...byId].map(([id, { files, kind }]) => ({ files, id, kind }));
};

const paths = await allFiles();
const contents = await Promise.all(
  paths.map(async (file) => await Bun.file(path.join(DIST, file)).bytes()),
);
// Catch a wall-clock timestamp leaking into the offline cache key during this same build.
const version = z
  .object({ id: z.string(), builtAt: z.iso.datetime() })
  .parse(await Bun.file(path.join(DIST, "version.json")).json());
if (!paths.includes(version.id)) {
  throw new Error("version.json must identify the client entry chunk");
}
for (const [index, bytes] of contents.entries()) {
  if (Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(version.builtAt)) {
    throw new Error(`Build timestamp embedded in ${paths[index]}`);
  }
}
const hashes = await Promise.all(contents.map(async (bytes) => await contentHash(bytes)));
const files: Record<string, string> = Object.fromEntries(
  paths.map((file, index): [string, string] => [file, hashes[index] ?? ""]),
);
const docs = docsOf(paths);
const docFiles = new Set(docs.flatMap((doc) => doc.files));
// Pages serves gzip, so the download estimate uses the compressed size.
const sizes: Record<string, number> = Object.fromEntries(
  paths.flatMap((file, index): [string, number][] => {
    const bytes = contents[index];
    return bytes !== undefined && docFiles.has(file)
      ? [[file, Bun.gzipSync(bytes).byteLength]]
      : [];
  }),
);
const manifest: OfflineManifest = {
  docs,
  files,
  precache: paths.filter((file) => isPrecached(file)),
  sizes,
  version: await contentHash(encode(JSON.stringify(files))),
};
await Bun.write(path.join(DIST, MANIFEST_PATH), JSON.stringify(manifest));

const result = await Bun.build({
  define: { VERSION: JSON.stringify(manifest.version) },
  entrypoints: [WORKER],
  minify: true,
  naming: "sw.js",
  outdir: DIST,
  target: "browser",
});
if (!result.success) {
  console.error(result.logs);
  process.exit(1);
}
console.log(
  `dist/sw.js: ${String(manifest.precache.length)} precached files, ${String(manifest.docs.length)} documents (${formatSize(Object.values(sizes).reduce((sum, size) => sum + size, 0))} gzip), version ${manifest.version}`,
);
