import { mock, spyOn } from "bun:test";

import {
  betterJudgeBundle,
  buildInfo,
  bundle,
  manifest,
} from "../../../scripts/integrity-paths.ts";
import * as deployment from "../../../scripts/integrity/deployment.ts";
import * as provenance from "../../../scripts/integrity/provenance.ts";

const scenario = process.env["VERIFY_SCENARIO"];
spyOn(Bun, "sleep").mockResolvedValue(undefined);
await mock.module("node:dns/promises", () => ({
  resolveCname: mock().mockResolvedValue(["iamnalinor.github.io."]),
  resolve4: mock().mockResolvedValue([]),
}));
await mock.module("../../../scripts/integrity/dns-checks.ts", () => ({
  checkDomain: mock().mockResolvedValue({
    discrepancies: scenario === "invalid" ? ["TLS invalid certificate"] : [],
    tlsStatus: scenario === "offline" ? "unverified" : "verified",
    warnings: [],
    views: [],
    authoritative: [],
    fingerprints: ["abc"],
    server: "GitHub.com",
  }),
}));

const sha = "a".repeat(40);
const release = { id: 1, run: 2, attempt: 1, workflowSha: sha, utc: "2026-12-28T00:00:00Z" };
const info = { ...release, notesRun: 2, notesSha: sha, sourceSha: sha, betterJudge: {} };
const files = [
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
];
const body = (file: string) => (file === buildInfo ? JSON.stringify(info) : "expected");
const list = files.map((file) => `${Bun.SHA256.hash(body(file), "hex")}  ${file}\n`).join("");

if (scenario !== "github") {
  spyOn(deployment, "activeRelease").mockResolvedValue(release);
}
spyOn(provenance, "verifyPublicPackage").mockResolvedValue("checked");
spyOn(provenance, "verifyAttestation").mockImplementation(async (_file, proof) => {
  if (proof === undefined || (await Bun.file(proof).text()) !== "current") {
    throw new Error("Signature rejected");
  }
  const runInvocationURI = `https://github.com/${provenance.hln}/actions/runs/2/attempts/1`;
  return [{ verificationResult: { signature: { certificate: { runInvocationURI } } } }];
});

const reads = new Map<string, number>();
function proofResponse(file: string, keepalive: boolean | undefined) {
  const count = (reads.get(file) ?? 0) + 1;
  reads.set(file, count);
  process.stderr.write(`proof ${file} ${String(keepalive)}\n`);
  // A further network retry would succeed and hide the rejected signature.
  if (count === 2 && file === scenario) {
    throw new DOMException("", "TimeoutError");
  }
  if (file === manifest) {
    return new Response(list);
  }
  return new Response(count === 1 ? "stale" : "current");
}

function respond(url: URL, init?: RequestInit) {
  if (url.hostname === "api.github.com") {
    return url.pathname.endsWith("/pages")
      ? Response.json({ cname: "hse.nalinor.dev", https_enforced: true, build_type: "workflow" })
      : new Response(null, { status: 503 });
  }
  const file = url.pathname.slice(1);
  if (file === manifest || file === bundle) {
    return proofResponse(file, init?.keepalive);
  }
  return new Response(body(file), { status: file.includes("__integrity_missing__") ? 404 : 200 });
}

spyOn(
  globalThis as { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> },
  "fetch",
).mockImplementation(async (input, init) => {
  await Promise.resolve();
  return respond(new URL(input instanceof Request ? input.url : input), init);
});
