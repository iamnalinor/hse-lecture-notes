/**
Copies the unmodified stock runtime assets of `libcurl.js` into `public/bj/curl/` (or a custom
target directory). Keeping `libcurl.mjs` and `libcurl.wasm` as separate static files avoids
bundling them into the application chunk and preserves LGPL-3.0-or-later relinkability.
*/
import { copyFile, mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const ASSETS = ["libcurl.mjs", "libcurl.wasm", "LICENSE"] as const;
// Preview Cloudflare Workers static assets cap individual files at 25 MiB.
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const resolvePackageDir = (): string => {
  const require = createRequire(path.join(import.meta.dirname, "../package.json"));
  return path.dirname(require.resolve("libcurl.js"));
};

const copyAsset = async (
  sourceDir: string,
  destinationDir: string,
  filename: string,
): Promise<number> => {
  const source = path.join(sourceDir, filename);
  const destination = path.join(destinationDir, filename);
  const info = await stat(source);
  if (info.size > MAX_ASSET_BYTES) {
    throw new Error(`Asset ${filename} exceeds ${String(MAX_ASSET_BYTES)} bytes`);
  }
  await copyFile(source, destination);
  return info.size;
};

export const copyCurlAssets = async (destinationDir: string): Promise<Record<string, number>> => {
  const sourceDir = resolvePackageDir();
  await mkdir(destinationDir, { recursive: true });
  const entries = await Promise.all(
    ASSETS.map(
      async (filename): Promise<readonly [string, number]> => [
        filename,
        await copyAsset(sourceDir, destinationDir, filename),
      ],
    ),
  );
  return Object.fromEntries(entries);
};

if (import.meta.main) {
  const target = process.argv[2];
  const defaultOutput = path.resolve(import.meta.dirname, "../public/bj/curl");
  const destination = target === undefined || target === "" ? defaultOutput : path.resolve(target);
  const sizes = await copyCurlAssets(destination);
  const summary = Object.entries(sizes)
    .map(([name, size]) => `${name} (${String(size)} B)`)
    .join(", ");
  console.log(`Copied libcurl.js assets to ${destination}: ${summary}`);
}
