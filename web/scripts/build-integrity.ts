import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { betterJudgeBundle, buildInfo, bundle, manifest, pathSegments } from "./integrity-paths.ts";

// Pages serves SVG and XML as documents without the CSP that the HTML shells carry, so a file
// opened by direct link would run its scripts in the site origin. TikZ output and the sitemap
// need none of these constructs; refuse them instead of trying to sanitize.
const activeMarkup = [
  // `:` catches namespace prefixes such as `<svg:script>`.
  /[<:](?:script|foreignObject|iframe|embed|object|handler|set|animate|animateMotion|animateTransform|animateColor)\b/iu,
  /<!DOCTYPE/iu,
  /<\?xml-stylesheet/iu,
  /http:\/\/www\.w3\.org\/1999\/xhtml/iu,
  /\son[a-z]+\s*=/iu,
  /javascript:/iu,
  // Only same-document references such as TikZ glyphs (`xlink:href="#g0-65"`).
  /\bhref\s*=\s*["'](?!#)/iu,
];
const documentTypes = /\.(?:svg|xml)$/iu;
const forbiddenTypes = /\.(?:xhtml?|xht|xslt?)$/iu;

async function assertInert(dist: string, file: string): Promise<void> {
  if (forbiddenTypes.test(file)) {
    throw new Error(`Active document type in build output: ${file}`);
  }
  if (!documentTypes.test(file)) {
    return;
  }
  const text = await Bun.file(path.join(dist, file)).text();
  const match = activeMarkup.find((pattern) => pattern.test(text));
  if (match !== undefined) {
    throw new Error(`Active content (${match.source}) in ${file}`);
  }
}

async function listSealedFiles(dist: string): Promise<string[]> {
  const files = await readdir(dist, { recursive: true, withFileTypes: true });
  const selected: string[] = [];
  for (const entry of files) {
    const file = path.relative(dist, path.join(entry.parentPath, entry.name));
    if (entry.isDirectory()) {
      continue;
    }
    if (!entry.isFile()) {
      throw new Error(`Unexpected filesystem entry: ${file}`);
    }
    pathSegments(file);
    if (file === manifest || file === bundle) {
      continue;
    }
    await assertInert(dist, file);
    selected.push(file);
  }
  return selected.toSorted((a, b) => a.localeCompare(b, "en"));
}

export async function writeChecksums(dist: string): Promise<number> {
  const files = await listSealedFiles(dist);
  const rows: string[] = [];
  for (const file of files) {
    const bytes = await Bun.file(path.join(dist, file)).arrayBuffer();
    rows.push(`${Bun.SHA256.hash(bytes, "hex")}  ${file}\n`);
  }
  await Bun.write(path.join(dist, manifest), rows.join(""));
  return files.length;
}

if (import.meta.main) {
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));
  const metadataPath = process.env["FRONTEND_BUILD_INFO"];
  if (metadataPath !== undefined) {
    await Bun.write(path.join(dist, buildInfo), Bun.file(metadataPath));
  }
  const packageBundle = process.env["FRONTEND_BJ_BUNDLE"];
  if (packageBundle !== undefined) {
    await Bun.write(path.join(dist, betterJudgeBundle), Bun.file(packageBundle));
  }
  console.log(`dist/${manifest}: ${String(await writeChecksums(dist))} files`);
}
