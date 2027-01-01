import { expect, spyOn, test } from "bun:test";
import { Buffer } from "node:buffer";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { confirmCname } from "../../../scripts/integrity/deployment.ts";
import { lockedPackage } from "../../../scripts/integrity/install-package.ts";
import {
  bj,
  bjPackage,
  bjWorkflow,
  cliFailure,
  confirmInvocation,
  verifyPublicPackage,
} from "../../../scripts/integrity/provenance.ts";
import {
  checkFile,
  eligibleValidator,
  IntegrityMismatch,
  type Validator,
} from "../../../scripts/integrity/site-fetch.ts";
import { rejectionMessage } from "../../support/rejection-message.ts";

const digest = Bun.SHA256.hash("expected", "hex");
const source = {
  path: "/assets/main.js",
  file: "assets/main.js",
  digest,
  status: 200,
};

test("incomplete responses report status without including response bodies", async () => {
  const operation = checkFile("https://example.test", source, undefined, () =>
    Promise.resolve(new Response("private source content", { status: 404 })),
  );
  const message = await rejectionMessage(operation);
  expect(message).toContain("HTTP 404");
  expect(message).not.toContain("private source content");
});

test("a verified statement from a stale run or attempt is rejected", () => {
  const uri = "https://github.com/iamnalinor/hse-lecture-notes/actions/runs/50/attempts/2";
  expect(() => {
    confirmInvocation(
      [
        {
          verificationResult: {
            signature: { certificate: { runInvocationURI: uri } },
          },
        },
      ],
      50,
      2,
    );
  }).not.toThrow();
  expect(() => {
    confirmInvocation(
      [
        {
          verificationResult: {
            signature: { certificate: { runInvocationURI: uri } },
          },
        },
      ],
      50,
      3,
    );
  }).toThrow("deployment freshness not confirmed");
});

test("uses 304 for a recent strong validator of an ordinary file and asks for identity bytes", async () => {
  const cached = { digest, etag: '"6b23a37c-8"', readAt: Date.now(), length: 8 };
  const seen: Headers[] = [];
  const request = (_url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push(headers);
    return Promise.resolve(
      headers.has("If-None-Match")
        ? new Response(null, { status: 304, headers: { etag: cached.etag } })
        : new Response("expected", { headers: { etag: cached.etag } }),
    );
  };
  const conditional = await checkFile(
    "https://example.test",
    source,
    { previous: cached },
    request,
  );
  expect(conditional.status).toBe(304);
  expect(seen.at(-1)?.get("If-None-Match")).toBe(cached.etag);
  expect(seen.at(-1)?.get("Accept-Encoding")).toBe("identity");
  for (const previous of [
    { ...cached, readAt: 0 },
    { ...cached, readAt: Date.now() + 60_000 },
    { ...cached, etag: 'W/"weak"' },
    { ...cached, digest: "0".repeat(64) },
  ]) {
    const full = await checkFile("https://example.test", source, { previous }, request);
    expect(full.status).toBe(200);
    expect(seen.at(-1)?.has("If-None-Match")).toBe(false);
    expect(full.validator?.etag).toBe(cached.etag);
  }
  const reread = await checkFile(
    "https://example.test",
    source,
    { previous: cached, reread: true },
    request,
  );
  expect(reread.status).toBe(200);
  expect(seen.at(-1)?.has("If-None-Match")).toBe(false);
  expect(reread.validator?.readAt).toBeGreaterThanOrEqual(cached.readAt);
});

const respond = (headers: Record<string, string>) => () =>
  Promise.resolve(new Response("expected", { headers }));
test("keeps validators only for identity responses with a strong tag and only when the cache is on", async () => {
  const strong = { etag: '"6b23a37c-8"' };
  expect(
    (await checkFile("https://example.test", source, {}, respond(strong))).validator?.etag,
  ).toBe(strong.etag);
  expect(
    (await checkFile("https://example.test", source, {}, respond({ etag: 'W/"weak"' }))).validator,
  ).toBeUndefined();
  const local: Headers[] = [];
  const plain = (_url: string, init?: RequestInit) => {
    local.push(new Headers(init?.headers));
    return Promise.resolve(new Response("expected", { headers: strong }));
  };
  expect(
    (await checkFile("https://example.test", source, undefined, plain)).validator,
  ).toBeUndefined();
  expect(local[0]?.has("Accept-Encoding")).toBe(false);
  const missing = { ...source, file: "404.html", path: "/__integrity_missing__/", status: 404 };
  const notFound = () =>
    Promise.resolve(new Response("expected", { status: 404, headers: strong }));
  expect(
    (await checkFile("https://example.test", missing, {}, notFound)).validator,
  ).toBeUndefined();
  expect(
    eligibleValidator({ digest, etag: strong.etag, readAt: Date.now(), length: 8 }, missing),
  ).toBeUndefined();
});

test("rejects malformed cached validators without throwing and falls back to a full read", async () => {
  const now = Date.now();
  const strongTag = '"6b23a37c-8"';
  const malformed = [
    { digest, readAt: now, length: 8 },
    { digest, etag: 12_345, readAt: now, length: 8 },
    { digest, etag: strongTag, readAt: now },
  ] as unknown as Validator[];
  const seen: Headers[] = [];
  const request = (_url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push(headers);
    return Promise.resolve(new Response("expected", { headers: { etag: strongTag } }));
  };
  for (const previous of malformed) {
    expect(eligibleValidator(previous, source, now)).toBeUndefined();
    const full = await checkFile("https://example.test", source, { previous }, request);
    expect(full.status).toBe(200);
    expect(seen.at(-1)?.has("If-None-Match")).toBe(false);
    expect(full.validator?.etag).toBe(strongTag);
  }
});

const dubiousResponse = (_url: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  return Promise.resolve(
    headers.has("If-None-Match")
      ? new Response(null, { status: 304, headers: { etag: '"different"' } })
      : new Response("changed"),
  );
};
test("re-downloads on a dubious 304 and detects bytes that no longer match", async () => {
  const dubious = await rejectionMessage(
    checkFile(
      "https://example.test",
      source,
      { previous: { digest, etag: '"verified"', readAt: Date.now(), length: 8 } },
      dubiousResponse,
    ),
  );
  expect(dubious).toContain("received");
});

test("a matching 304 that announces HTML is a mismatch", async () => {
  const etag = '"6b23a37c-8"';
  const answer = (type: string) => () =>
    Promise.resolve(new Response(null, { status: 304, headers: { etag, "content-type": type } }));
  const previous = { digest, etag, readAt: Date.now(), length: 8 };
  const check = async (type: string) =>
    await checkFile("https://example.test", source, { previous }, answer(type));
  expect((await check("text/javascript")).status).toBe(304);
  expect(await rejectionMessage(check("text/html"))).toContain("received HTML");
});

test("distinguishes an HTML fallback from the requested executable asset", async () => {
  expect(
    await rejectionMessage(
      checkFile("https://example.test", source, undefined, () =>
        Promise.resolve(
          new Response("<html>login with secret</html>", {
            headers: { "content-type": "text/html" },
          }),
        ),
      ),
    ),
  ).toContain("received HTML instead of the requested resource");
});

test("forbids redirects without surfacing location headers", async () => {
  const result = checkFile("https://example.test", source, undefined, () =>
    Promise.resolve(Response.redirect("https://example.test/assets/main.js?token=secret", 302)),
  );
  const message = await rejectionMessage(result);
  expect(message).toContain("HTTP 302");
  expect(message).not.toContain("token");
});

const integrity = `sha512-${new Bun.CryptoHasher("sha512").update("archive").digest("base64")}`;

function lockFixture(version: string) {
  const pkg = { dependencies: { [bjPackage]: version } };
  const url = `https://npm.pkg.github.com/download/${bjPackage}/${version}/123abc`;
  const entry = [`${bjPackage}@${version}`, url, {}, integrity];
  const lock = {
    workspaces: { "": { dependencies: { ...pkg.dependencies } } },
    packages: { [bjPackage]: entry },
  };
  return { pkg, lock, url, entry };
}

for (const version of ["0.1.1", "2.3.4", "3.2.1-rc.2"]) {
  test(`uses the exact manifest version ${version} in the lockfile`, () => {
    const { pkg, lock, url } = lockFixture(version);
    expect(lockedPackage(pkg, lock)).toEqual({ version, url, integrity });
  });
}

test("refuses ranges, lockfile version mismatches, foreign URLs and invalid SHA-512 tokens", () => {
  const { pkg, lock, entry, url } = lockFixture("2.3.4");
  for (const version of ["^2.3.4", "latest", "02.3.4", "2.3.4-rc.02"]) {
    expect(() => lockedPackage(lockFixture(version).pkg, lock)).toThrow("web/package.json");
  }
  lock.workspaces[""].dependencies[bjPackage] = "2.3.5";
  expect(() => lockedPackage(pkg, lock)).toThrow("does not match web/package.json");
  lock.workspaces[""].dependencies[bjPackage] = "2.3.4";
  entry[0] = `${bjPackage}@2.3.5`;
  expect(() => lockedPackage(pkg, lock)).toThrow("does not match web/package.json");
  entry[0] = `${bjPackage}@2.3.4`;
  for (const otherUrl of [
    url.replace("2.3.4", "2.3.5"),
    url.replace("2.3.4", "2x3x4"),
    url.replace("npm.pkg.github.com", "untrusted.test"),
    `${url}?token=secret`,
    `${url}/extra`,
  ]) {
    entry[1] = otherUrl;
    expect(() => lockedPackage(pkg, lock)).toThrow("invalid archive URL");
    expect(() => lockedPackage(pkg, lock)).not.toThrow("secret");
  }
  entry[1] = url;
  for (const invalid of [`sha256-${"0".repeat(64)}`, `sha512-${"B".repeat(86)}==`]) {
    entry[3] = invalid;
    expect(() => lockedPackage(pkg, lock)).toThrow("invalid SHA-512");
  }
});

test("public verification binds each version to the package's attested release SHA", async () => {
  const temp = await mkdtemp(path.join(tmpdir(), "hln-verify-package-test-"));
  const command = path.join(temp, "gh");
  const bundle = path.join(temp, "bundle.jsonl");
  const originalPath = process.env["PATH"];
  const first = {
    version: "0.1.1",
    release: "a".repeat(40),
    source: "b".repeat(40),
    digest,
    integrity,
  };
  const second = { ...first, version: "2.3.4", release: "c".repeat(40), source: "d".repeat(40) };
  const releases = [first, second];
  const api = spyOn(
    globalThis as { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> },
    "fetch",
  ).mockImplementation((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    for (const { release, source, version } of releases) {
      const base = `https://api.github.com/repos/${bj}`;
      if (url === `${base}/commits/${release}`) {
        return Promise.resolve(Response.json({ sha: release, parents: [{ sha: source }] }));
      }
      if (url === `${base}/contents/packages/better-judge/package.json?ref=${release}`) {
        const content = Buffer.from(JSON.stringify({ name: bjPackage, version })).toString(
          "base64",
        );
        return Promise.resolve(Response.json({ type: "file", encoding: "base64", content }));
      }
    }
    return Promise.resolve(new Response("contents with a secret", { status: 404 }));
  });
  try {
    await Bun.write(
      command,
      `#!/bin/bash
set -euo pipefail
[[ "$1 $2" == "attestation verify" ]]
[[ "$*" == *"--repo ${bj} --signer-workflow ${bj}/${bjWorkflow} --source-ref refs/heads/main"* ]]
[[ "$*" == *"--source-digest ${first.release} --signer-digest ${first.release}"* ||
   "$*" == *"--source-digest ${second.release} --signer-digest ${second.release}"* ]]
[[ "$*" == *"--deny-self-hosted-runners --format json --bundle ${bundle}" ]]
[[ "$(cat "$3")" == "${digest}  better-judge.tgz" ]]
echo '[{"verificationResult":{"statement":{"subject":[{"digest":{"sha256":"${digest}"}}]}}}]'
`,
    );
    await Bun.$`chmod 700 ${command}`;
    process.env["PATH"] = `${temp}:${originalPath ?? ""}`;
    expect(Bun.which("gh", { PATH: process.env["PATH"] })).toBe(command);

    for (const proof of releases) {
      expect(await verifyPublicPackage(proof, temp, bundle)).toContain(
        `/repos/${bj}/attestations/sha256:`,
      );
    }
    expect(
      await rejectionMessage(
        verifyPublicPackage({ ...first, version: second.version }, temp, bundle),
      ),
    ).toContain("version 0.1.1 does not match build version 2.3.4");
    expect(
      await rejectionMessage(
        verifyPublicPackage({ ...first, source: second.source }, temp, bundle),
      ),
    ).toContain("first parent of the release commit");
    const tampered = await rejectionMessage(
      verifyPublicPackage({ ...first, digest: "0".repeat(64) }, temp, bundle),
    );
    expect(tampered).toContain("Attestation verification");

    api.mockImplementation((input) => {
      const url = input instanceof Request ? input.url : input.toString();
      return Promise.resolve(
        url.endsWith(`/commits/${first.release}`)
          ? Response.json({ sha: first.release, parents: [{ sha: first.source }] })
          : new Response("contents with a secret", { status: 404 }),
      );
    });
    const failure = verifyPublicPackage(first, temp, bundle);
    const message = await rejectionMessage(failure);
    expect(message).toContain("HTTP 404");
    expect(message).not.toContain("secret");
  } finally {
    api.mockRestore();
    if (originalPath === undefined) {
      delete process.env["PATH"];
    } else {
      process.env["PATH"] = originalPath;
    }
    await rm(temp, { recursive: true, force: true });
  }
});

test("rejects foreign DNS and accepts DNS case and trailing dot normalization", () => {
  expect(confirmCname(["IAMNALINOR.github.io."])).toBe("iamnalinor.github.io");
  expect(() => confirmCname(["unrelated.github.io"])).toThrow(IntegrityMismatch);
});

test("copies the transport error class without a query string or a response body", () => {
  expect(
    cliFailure("HTTP 403 unexpected https://github.com/x?token=secret before response", 1),
  ).toBe("HTTP 403");
  expect(cliFailure("request timed out when retrieving private data", 1)).toBe("request timed out");
  expect(cliFailure("npm error code E403", 1)).toBe("HTTP 403");
  expect(cliFailure("error: GET https://registry.test/path?secret=hidden - 401", 1)).toBe(
    "HTTP 401",
  );
  expect(cliFailure("npm error code EINTEGRITY", 1)).toBe("EINTEGRITY");
});
