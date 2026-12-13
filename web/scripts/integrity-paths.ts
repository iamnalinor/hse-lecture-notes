export const manifest = "SHA256SUMS";
export const bundle = "SHA256SUMS.sigstore.json";
export const buildInfo = "build-info.json";
export const betterJudgeBundle = "better-judge.sigstore.jsonl";

function hasControl(path: string): boolean {
  for (const char of path) {
    const point = char.codePointAt(0) ?? 0;
    if (point === 127 || point < 32) {
      return true;
    }
  }
  return false;
}

export function pathSegments(path: string): string[] {
  const segments = path.split("/");
  if (
    path.includes("\\") ||
    hasControl(path) ||
    segments.some((segment) => ["", ".", ".."].includes(segment))
  ) {
    throw new Error("Invalid relative checksum path");
  }
  return segments;
}

export function webPath(path: string): string {
  return `/${pathSegments(path)
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}
