import { hln, sha, validatePackageProof, type BetterJudge } from "./provenance.ts";
import type { BuildInfo } from "./deployment.ts";

const output = process.argv[2];
const packageMetadata = process.argv[3];
const metadata: BuildInfo = {
  sourceSha: Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
  workflowSha: process.env["GITHUB_WORKFLOW_SHA"] ?? "",
  run: Number(process.env["GITHUB_RUN_ID"]),
  attempt: Number(process.env["GITHUB_RUN_ATTEMPT"]),
  notesSha: process.env["NOTES_SHA"] ?? "",
  notesRun: Number(process.env["NOTES_RUN"]),
  betterJudge: packageMetadata && ((await Bun.file(packageMetadata).json()) as BetterJudge),
} as BuildInfo;
if (
  process.env["GITHUB_REPOSITORY"] !== hln ||
  process.env["GITHUB_REF"] !== "refs/heads/main" ||
  metadata.workflowSha !== process.env["GITHUB_SHA"] ||
  !sha.test(metadata.workflowSha) ||
  metadata.sourceSha !== metadata.workflowSha ||
  metadata.notesSha !== metadata.workflowSha ||
  metadata.notesRun !== metadata.run ||
  ![metadata.run, metadata.attempt, metadata.notesRun].every(
    (value) => Number.isSafeInteger(value) && value > 0,
  ) ||
  !output ||
  !packageMetadata
) {
  throw new Error(
    "Writing build-info.json — missing or inconsistent source, workflow or notes metadata",
  );
}
validatePackageProof(metadata.betterJudge);
await Bun.write(output, JSON.stringify(metadata, null, 2) + "\n");
console.log(
  `Sources ${metadata.sourceSha}, workflow ${metadata.workflowSha}, notes ${metadata.notesSha} (run ${metadata.notesRun})`,
);
