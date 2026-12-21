import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

// Run the actual shell scripts with no network or repository mutations.
const stub = `
git() {
  echo "git $*" >> "$RUNNER_TEMP/calls"
  case "$1" in
    ls-remote) if [[ -f "$RUNNER_TEMP/pushed" ]]; then echo next; else echo "$PREVIOUS"; fi ;;
    rev-parse) echo "$PREVIOUS" ;;
    log) echo "$HISTORY" ;;
    diff) if [[ "$2" == --cached ]]; then [[ "$CHANGED" == no ]]; else echo '2 files changed'; fi ;;
    write-tree) echo tree ;;
    commit-tree) echo next ;;
    push) touch "$RUNNER_TEMP/pushed" ;;
  esac
}
gh() {
  echo "gh $*" >> "$RUNNER_TEMP/calls"
  case "$1 $2" in
    'pr list') echo "$PR" ;;
    'api '*) echo "$ISSUES" ;;
  esac
}
`;

async function scenario(command: string, vars: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), "hln-workflow-"));
  try {
    const child = Bun.spawnSync(["bash", "-c", `${stub}\nsource .github/scripts/${command}`], {
      cwd: root,
      env: {
        PATH: process.env["PATH"] ?? "",
        RUNNER_TEMP: dir,
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_RUN_ID: "23",
        GITHUB_SHA: "main",
        PR: "",
        PREVIOUS: "",
        HISTORY: "",
        CHANGED: "yes",
        ISSUES: "",
        ...vars,
      },
    });
    const body = Bun.file(path.join(dir, "vendor-report.md"));
    return {
      exit: child.exitCode,
      error: child.stderr.toString(),
      calls: await Bun.file(path.join(dir, "calls")).text(),
      body: (await body.exists()) ? await body.text() : "",
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const identity = "github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>";
const bot = `${identity} ${identity}`;

test("sync preserves previous bot history and explicitly dispatches both CI workflows", async () => {
  for (const vars of [{}, { PR: "42", PREVIOUS: "old", HISTORY: bot }]) {
    const sync = await scenario("sync-vendor.sh", vars);
    expect(sync.exit).toBe(0);
    expect(sync.body).toContain("oauth.telegram.org");
    expect(sync.body).toContain("googletagmanager.com");
    expect(sync.body).toContain("/compare/main...next");
    expect(sync.calls).toContain("git push origin next:refs/heads/bot/sync_vendor");
    expect(sync.calls).toContain("gh workflow run web.yml --ref bot/sync_vendor");
    expect(sync.calls).toContain("gh workflow run pr-preview.yml --ref bot/sync_vendor");
    if (vars.PR !== undefined && vars.PR !== "") {
      expect(sync.calls).toContain("-p HEAD -p old");
    }
  }
});

test("sync leaves a human commit below the tip untouched even with no upstream diff", async () => {
  for (const CHANGED of ["yes", "no"]) {
    const sync = await scenario("sync-vendor.sh", {
      PR: "42",
      PREVIOUS: "old",
      HISTORY: `${bot}\nHuman`,
      CHANGED,
    });
    expect(sync.exit).toBe(1);
    expect(sync.error).toContain("Manual review");
    expect(sync.calls).not.toContain("git push");
    expect(sync.calls).not.toContain("gh pr close");
  }
  expect((await scenario("sync-vendor.sh", { CHANGED: "no" })).exit).toBe(0);
});

test("identical workflow failures share an incident until recovery", async () => {
  const ISSUES = "42\tSync failed";
  expect((await scenario("workflow-alert.sh Sync failure", {})).calls).toContain("gh issue create");
  expect((await scenario("workflow-alert.sh Sync failure", { ISSUES })).calls).not.toContain(
    "gh issue",
  );
  expect((await scenario("workflow-alert.sh Sync success", { ISSUES })).calls).toContain(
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
