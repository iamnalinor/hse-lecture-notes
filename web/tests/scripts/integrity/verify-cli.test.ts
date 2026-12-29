import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const successful = "2026-12-19T13:15:00Z";

// Exercise the real CLI and report writer without making public network calls.
async function verify(scenario: "github" | "invalid" | "offline", isJson = false) {
  const dir = await mkdtemp(path.join(tmpdir(), "hln-cli-"));
  const file = path.join(dir, "report.json");
  const cache = path.join(dir, "cache.json");
  const preload = path.join(dir, "fixture.ts");
  try {
    await Bun.write(cache, JSON.stringify({ lastSuccessfulCheck: successful }));
    await Bun.write(
      preload,
      `
      import { mock } from "bun:test";
      Bun.sleep = async () => {};
      mock.module("node:dns/promises", () => ({
        resolveCname: async () => ["iamnalinor.github.io."],
        resolve4: async () => [],
      }));
      mock.module(${JSON.stringify(path.join(root, "web/scripts/integrity/dns-checks.ts"))}, () => ({
        checkDomain: async () => ({
          discrepancies: ${scenario === "invalid" ? '["TLS invalid certificate"]' : "[]"},
          tlsStatus: "${{ offline: "unverified", invalid: "mismatch", github: "verified" }[scenario]}",
          warnings: [], views: [], authoritative: [], fingerprints: ["abc"], server: "GitHub.com",
        }),
      }));
      globalThis.fetch = async (url) => String(url).endsWith("/pages")
        ? Response.json({ cname: "hse.nalinor.dev", https_enforced: true, build_type: "workflow" })
        : new Response(null, { status: 503 });
    `,
    );
    const child = Bun.spawn(
      [
        process.execPath,
        "--preload",
        preload,
        "web/scripts/integrity/verify.ts",
        "https://hse.nalinor.dev",
        ...(isJson ? ["--json"] : []),
      ],
      {
        cwd: root,
        env: {
          PATH: process.env["PATH"] ?? "",
          GITHUB_REPOSITORY: "iamnalinor/hse-lecture-notes",
          GITHUB_REF: "refs/heads/main",
          GITHUB_EVENT_NAME: "workflow_dispatch",
          FRONTEND_VERIFY_REPORT: file,
          FRONTEND_VERIFY_CACHE: cache,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(exit).toBe(1);
    const report = (await Bun.file(file).json()) as {
      status: string;
      failed: null | string;
      discrepancies: string[];
      lastSuccessfulCheck: null | string;
    };
    if (isJson) {
      expect(JSON.parse(stdout)).toEqual(report);
    }
    return { stdout, stderr, report };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("unreachable TLS never prints a checkmark or declares a mismatch", async () => {
  const { stdout, stderr, report } = await verify("offline");
  expect(stdout).not.toContain("✓ TLS");
  expect(stderr).toContain("Verification incomplete");
  expect(stderr).toContain(successful);
  expect(report).toMatchObject({
    status: "unverified",
    discrepancies: [],
    lastSuccessfulCheck: successful,
  });
});

test("a rejected TLS certificate produces a failed mismatch report", async () => {
  const { report } = await verify("invalid", true);
  expect(report).toMatchObject({ status: "mismatch", discrepancies: ["TLS invalid certificate"] });
});

test("an active release API failure is captured in JSON before cache reuse", async () => {
  const { report } = await verify("github", true);
  expect(report.status).toBe("unverified");
  expect(report.failed).toContain("deployments");
  expect(report.failed).toContain("HTTP 503");
});
