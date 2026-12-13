import {
  betterJudgeBundle,
  buildInfo,
  bundle,
  manifest,
  pathSegments,
  webPath,
} from "../../web/scripts/integrity-paths.ts";

function checksumLines(text: string): string[] {
  const lines = text.split("\n");
  if (lines.pop() !== "" || lines.length === 0 || lines.length > 10_000) {
    throw new Error("Invalid SHA256SUMS length or line ending");
  }
  return lines;
}

export function parseChecksums(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of checksumLines(text)) {
    const match = /^([a-f0-9]{64}) {2}(.+)$/u.exec(line);
    const [, digest, path] = match ?? [];
    if (digest === undefined || path === undefined) {
      throw new Error("Malformed SHA256SUMS entry");
    }
    pathSegments(path);
    if (path === manifest || path === bundle || entries.has(path)) {
      throw new Error("Duplicate or self-referential SHA256SUMS entry");
    }
    entries.set(path, digest);
  }
  return entries;
}

export type SiteCheck = {
  path: string;
  file: string;
  digest: string;
  status: number;
};

function listedFiles(entries: ReadonlyMap<string, string>): SiteCheck[] {
  const checks: SiteCheck[] = [];
  for (const [file, digest] of entries) {
    const path = webPath(file);
    checks.push({ digest, file, path, status: 200 });
    if (path.endsWith("/index.html")) {
      checks.push({ digest, file, path: path.slice(0, -"index.html".length), status: 200 });
    }
  }
  return checks;
}

export function siteChecks(entries: Map<string, string>): SiteCheck[] {
  for (const file of [
    "index.html",
    "404.html",
    "ejudge/index.html",
    "ejudge/login/index.html",
    "sw.js",
    "offline-manifest.json",
    "version.json",
    "bj/runner/sandbox.html",
    buildInfo,
    betterJudgeBundle,
  ]) {
    if (!entries.has(file)) {
      throw new Error(`Required checksum is missing: ${file}`);
    }
  }
  const checks = listedFiles(entries);
  const digest = entries.get("404.html");
  if (digest === undefined) {
    throw new Error("Required checksum is missing: 404.html");
  }
  for (const path of ["/__integrity_missing__/", "/ejudge/__integrity_missing__/"]) {
    if (checks.some((check) => check.path === path)) {
      throw new Error("Missing route probe exists in SHA256SUMS");
    }
    checks.push({ digest, file: "404.html", path, status: 404 });
  }
  return checks;
}
