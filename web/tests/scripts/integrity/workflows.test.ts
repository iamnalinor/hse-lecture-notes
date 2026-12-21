import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

// Run the actual shell scripts with no network or repository mutations.
const stub = `
gh() {
  echo "gh $*" >> "$RUNNER_TEMP/calls"
  case "$1 $2" in
    'api '*) echo "$ISSUES" ;;
  esac
}
`;

async function scenario(command: string, vars: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), "hln-workflow-"));
  try {
    Bun.spawnSync(["bash", "-c", `${stub}\nsource .github/scripts/${command}`], {
      cwd: root,
      env: {
        PATH: process.env["PATH"] ?? "",
        RUNNER_TEMP: dir,
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_RUN_ID: "23",
        ISSUES: "",
        ...vars,
      },
    });
    return await Bun.file(path.join(dir, "calls")).text();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("identical workflow failures share an incident until recovery", async () => {
  const ISSUES = "42\tSync failed";
  expect(await scenario("workflow-alert.sh Sync failure", {})).toContain("gh issue create");
  expect(await scenario("workflow-alert.sh Sync failure", { ISSUES })).not.toContain("gh issue");
  expect(await scenario("workflow-alert.sh Sync success", { ISSUES })).toContain(
    "gh issue close 42",
  );
});

test("Pages records only notes from the same commit and workflow run", async () => {
  const temp = await mkdtemp(path.join(tmpdir(), "hln-build-info-"));
  try {
    const sha = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root }).stdout.toString().trim();
    const proof = path.join(temp, "package.json");
    const output = path.join(temp, "build-info.json");
    await Bun.write(
      proof,
      JSON.stringify({
        release: "a".repeat(40),
        source: "b".repeat(40),
        version: "0.1.2",
        digest: "c".repeat(64),
        integrity: `sha512-${"A".repeat(86)}==`,
      }),
    );
    const write = (notesSha: string, notesRun: string) =>
      Bun.spawnSync(
        [process.execPath, "web/scripts/integrity/write-build-info.ts", output, proof],
        {
          cwd: root,
          env: {
            PATH: process.env["PATH"] ?? "",
            GITHUB_REPOSITORY: "iamnalinor/hse-lecture-notes",
            GITHUB_REF: "refs/heads/main",
            GITHUB_RUN_ID: "23",
            GITHUB_RUN_ATTEMPT: "1",
            GITHUB_SHA: sha,
            GITHUB_WORKFLOW_SHA: sha,
            NOTES_SHA: notesSha,
            NOTES_RUN: notesRun,
          },
        },
      ).exitCode;
    expect(write("d".repeat(40), "23")).toBe(1);
    expect(write(sha, "22")).toBe(1);
    expect(await Bun.file(output).exists()).toBe(false);
    expect(write(sha, "23")).toBe(0);
    expect(await Bun.file(output).json()).toMatchObject({ notesRun: 23, notesSha: sha });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
