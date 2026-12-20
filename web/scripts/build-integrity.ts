import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assertInertDocument } from "./inert-documents.ts";
import { betterJudgeBundle, buildInfo, bundle, manifest, pathSegments } from "./integrity-paths.ts";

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
    assertInertDocument(file, await Bun.file(path.join(dist, file)).bytes());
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
