import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { bundle, manifest } from "../../../scripts/integrity-paths.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const successful = "2026-12-19T13:15:00Z";

type Scenario = "github" | "invalid" | "offline" | "recovered" | typeof bundle | typeof manifest;

// Exercise the real CLI and report writer without making public network calls.
async function verify(scenario: Scenario, isJson = false) {
  const dir = await mkdtemp(path.join(tmpdir(), "hln-cli-"));
  const file = path.join(dir, "report.json");
  const cache = path.join(dir, "cache.json");
  const preload = path.join(import.meta.dir, "verify-cli-fixture.ts");
  try {
    await Bun.write(cache, JSON.stringify({ lastSuccessfulCheck: successful }));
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
          VERIFY_SCENARIO: scenario,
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
    expect(exit, stderr).toBe(scenario === "recovered" ? 0 : 1);
    const report = (await Bun.file(file).json()) as {
      status: string;
      failed: null | string;
      discrepancies: string[];
      lastSuccessfulCheck: null | string;
    };
    if (isJson) {
      expect(JSON.parse(stdout)).toEqual(report);
    }
    const requests = stderr.split("\n").filter((line) => line.startsWith("proof "));
    return { stdout, stderr, report, requests };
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

for (const proof of [manifest, bundle] as const) {
  test(`a timeout rereading ${proof} retains the rejected signature`, async () => {
    const { report, requests } = await verify(proof, true);
    expect(report.status).toBe("mismatch");
    expect(report.failed).toContain("Signature rejected");
    expect(requests).toEqual([
      `proof ${manifest} true`,
      `proof ${bundle} true`,
      `proof ${manifest} false`,
      ...(proof === bundle ? [`proof ${bundle} false`] : []),
    ]);
  });
}

test("a successful fresh CDN reread clears a rejected signature", async () => {
  const { report, requests } = await verify("recovered", true);
  expect(report).toMatchObject({ status: "verified", failed: null, discrepancies: [] });
  expect(requests).toEqual([
    `proof ${manifest} true`,
    `proof ${bundle} true`,
    `proof ${manifest} false`,
    `proof ${bundle} false`,
    `proof ${manifest} true`,
  ]);
});
