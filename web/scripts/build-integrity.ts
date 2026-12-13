import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { betterJudgeBundle, buildInfo, bundle, manifest, pathSegments } from "./integrity-paths.ts";

const manifests = new Set([
  betterJudgeBundle,
  buildInfo,
  "offline-manifest.json",
  "version.json",
  "data/courses.json",
]);

function isCovered(file: string): boolean {
  if (file === manifest || file === bundle) {
    return false;
  }
  if (
    file.startsWith("bj/runner/") ||
    file.startsWith("bj/curl/") ||
    manifests.has(file) ||
    /\.(?:html?|[cm]?js|css|wasm|webmanifest)$/iu.test(file)
  ) {
    return true;
  }
  if (
    /\.(?:png|jpe?g|gif|webp|avif|ico|svg|pdf|md|txt|xml|ttf|woff2?|otf)$/iu.test(file) ||
    (file.startsWith("data/") && file.endsWith(".json"))
  ) {
    return false;
  }
  throw new Error(`Unclassified build output: ${file}`);
}

async function listCoveredFiles(dist: string): Promise<string[]> {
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
    if (isCovered(file)) {
      selected.push(file);
    }
  }
  return selected.toSorted((a, b) => a.localeCompare(b, "en"));
}

export async function writeChecksums(dist: string): Promise<number> {
  const files = await listCoveredFiles(dist);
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
