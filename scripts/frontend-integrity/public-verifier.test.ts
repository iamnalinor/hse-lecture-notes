import { expect, spyOn, test } from "bun:test";
import { Buffer } from "node:buffer";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lockedPackage } from "./install-package.ts";
import { checkFile, eligibleValidator, rereadSample } from "./site-fetch.ts";
import { confirmCname } from "./deployment.ts";
import { bj, bjPackage, bjWorkflow, cliFailure, confirmInvocation, verifyPublicPackage } from "./provenance.ts";

const digest = Bun.SHA256.hash("expected", "hex");
const source = {
	path: "/assets/main.js",
	file: "assets/main.js",
	digest,
	status: 200,
};

test("a successful HTTP response with substituted bytes fails verification", async () => {
	await expect(
		checkFile(
			"https://example.test",
			source,
			undefined,
			async () =>
				new Response("changed", {
					headers: { "content-type": "application/javascript" },
				}),
		),
	).rejects.toThrow("expected " + digest);
});

test("incomplete responses report status without including response bodies", async () => {
	const operation = checkFile(
		"https://example.test",
		source,
		undefined,
		async () => new Response("private source content", { status: 404 }),
	);
	await expect(operation).rejects.toThrow("HTTP 404");
	await expect(operation).rejects.not.toThrow("private source content");
});

test("a verified statement from a stale run or attempt is rejected", () => {
	const uri =
		"https://github.com/iamnalinor/hse-lecture-notes/actions/runs/50/attempts/2";
	expect(() =>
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
		),
	).not.toThrow();
	expect(() =>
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
		),
	).toThrow("актуальность не подтверждена");
});

test("uses 304 for a recent strong validator of an ordinary file and asks for identity bytes", async () => {
	const cached = { digest, etag: '"6b23a37c-8"', readAt: Date.now(), length: 8 };
	const seen: Headers[] = [];
	const request = async (_url: string, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		seen.push(headers);
		return headers.has("If-None-Match")
			? new Response(null, { status: 304, headers: { etag: cached.etag } })
			: new Response("expected", { headers: { etag: cached.etag } });
	};
	const conditional = await checkFile("https://example.test", source, { previous: cached }, request);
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
	const reread = await checkFile("https://example.test", source, { previous: cached, reread: true }, request);
	expect(reread.status).toBe(200);
	expect(seen.at(-1)?.has("If-None-Match")).toBe(false);
	expect(reread.validator?.readAt).toBeGreaterThanOrEqual(cached.readAt);
});

test("keeps validators only for identity responses with a strong tag and only when the cache is on", async () => {
	const respond = (headers: Record<string, string>) => async () => new Response("expected", { headers });
	const strong = { etag: '"6b23a37c-8"' };
	expect((await checkFile("https://example.test", source, {}, respond(strong))).validator?.etag).toBe(strong.etag);
	expect((await checkFile("https://example.test", source, {}, respond({ etag: 'W/"weak"' }))).validator).toBeUndefined();
	const local: Headers[] = [];
	const plain = async (_url: string, init?: RequestInit) => {
		local.push(new Headers(init?.headers));
		return new Response("expected", { headers: strong });
	};
	expect((await checkFile("https://example.test", source, undefined, plain)).validator).toBeUndefined();
	expect(local[0]?.has("Accept-Encoding")).toBe(false);
	const missing = { ...source, file: "404.html", path: "/__integrity_missing__/", status: 404 };
	const notFound = async () => new Response("expected", { status: 404, headers: strong });
	expect((await checkFile("https://example.test", missing, {}, notFound)).validator).toBeUndefined();
	expect(
		eligibleValidator({ digest, etag: strong.etag, readAt: Date.now(), length: 8 }, missing),
	).toBeUndefined();
});

test("rereads the HTML entry points and a random 10-15% of cached files in full", () => {
	const now = Date.now();
	const checks = Array.from({ length: 200 }, (_, index) => ({
		...source,
		file: `data/${index}.json`,
		path: `/data/${index}.json`,
	}));
	const entry = ["index.html", "ejudge/index.html", "ejudge/login/index.html", "sw.js"];
	for (const file of entry) checks.push({ ...source, file, path: "/" + file });
	checks.push({ ...source, file: "index.html", path: "/" });
	const previous = Object.fromEntries(
		checks.map(({ path }) => [path, { digest, etag: '"tag"', readAt: now, length: 8 }]),
	);
	delete previous["/data/0.json"];
	let state = 1;
	const random = () => {
		state = (state * 48271) % 2147483647;
		return state / 2147483647;
	};
	const first = rereadSample(checks, previous, random, now);
	for (const path of ["/", "/index.html", "/ejudge/index.html", "/ejudge/login/index.html", "/sw.js"]) {
		expect(first.has(path)).toBe(true);
	}
	expect(first.has("/data/0.json")).toBe(false);
	const sampled = [...first].filter((path) => path.startsWith("/data/")).length;
	expect(sampled).toBeGreaterThanOrEqual(Math.ceil(0.1 * 199));
	expect(sampled).toBeLessThanOrEqual(Math.ceil(0.15 * 199));
	const second = rereadSample(checks, previous, random, now);
	expect([...second].sort()).not.toEqual([...first].sort());
	expect(rereadSample(checks, {}, random, now).size).toBe(0);
	const capped = rereadSample(checks, previous, random, now, 8 * 5);
	expect([...capped].filter((path) => path.startsWith("/data/")).length).toBe(5);
});

test("re-downloads on a dubious 304 and detects bytes that no longer match", async () => {
	const request = async (_url: string, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		return headers.has("If-None-Match")
			? new Response(null, { status: 304, headers: { etag: '"different"' } })
			: new Response("changed");
	};
	await expect(
		checkFile(
			"https://example.test",
			source,
			{ previous: { digest, etag: '"verified"', readAt: Date.now(), length: 8 } },
			request,
		),
	).rejects.toThrow("received");
});

test("distinguishes an HTML fallback from the requested executable asset", async () => {
	await expect(
		checkFile(
			"https://example.test",
			source,
			undefined,
			async () =>
				new Response("<html>login with secret</html>", {
					headers: { "content-type": "text/html" },
				}),
		),
	).rejects.toThrow("получен HTML вместо ресурса");
});

test("forbids redirects without surfacing location headers", async () => {
	const result = checkFile(
		"https://example.test",
		source,
		undefined,
		async () =>
			Response.redirect(
				"https://example.test/assets/main.js?token=secret",
				302,
			),
	);
	await expect(result).rejects.toThrow("HTTP 302");
	await expect(result).rejects.not.toThrow("token");
});

const integrity = "sha512-" + new Bun.CryptoHasher("sha512").update("archive").digest("base64");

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
	expect(() => lockedPackage(pkg, lock)).toThrow("не совпадает с web/package.json");
	lock.workspaces[""].dependencies[bjPackage] = "2.3.4";
	entry[0] = `${bjPackage}@2.3.5`;
	expect(() => lockedPackage(pkg, lock)).toThrow("не совпадает с web/package.json");
	entry[0] = `${bjPackage}@2.3.4`;
	for (const otherUrl of [
		url.replace("2.3.4", "2.3.5"),
		url.replace("2.3.4", "2x3x4"),
		url.replace("npm.pkg.github.com", "untrusted.test"),
		url + "?token=secret",
		url + "/extra",
	]) {
		entry[1] = otherUrl;
		expect(() => lockedPackage(pkg, lock)).toThrow("неверный URL архива");
		expect(() => lockedPackage(pkg, lock)).not.toThrow("secret");
	}
	entry[1] = url;
	for (const invalid of ["sha256-" + "0".repeat(64), "sha512-" + "B".repeat(86) + "=="]) {
		entry[3] = invalid;
		expect(() => lockedPackage(pkg, lock)).toThrow("некорректный SHA-512");
	}
});

test("public verification binds each version to the package's attested release SHA", async () => {
	const temp = await mkdtemp(join(tmpdir(), "hln-verify-package-test-"));
	const command = join(temp, "gh");
	const bundle = join(temp, "bundle.jsonl");
	const originalPath = process.env["PATH"];
	const first = { version: "0.1.1", release: "a".repeat(40), source: "b".repeat(40), digest, integrity };
	const second = { ...first, version: "2.3.4", release: "c".repeat(40), source: "d".repeat(40) };
	const releases = [first, second];
	const api = spyOn(globalThis as { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> }, "fetch").mockImplementation(async (input) => {
		const url = String(input);
		for (const { release, source, version } of releases) {
			const base = `https://api.github.com/repos/${bj}`;
			if (url === `${base}/commits/${release}`) {
				return Response.json({ sha: release, parents: [{ sha: source }] });
			}
			if (url === `${base}/contents/packages/better-judge/package.json?ref=${release}`) {
				const content = Buffer.from(JSON.stringify({ name: bjPackage, version })).toString("base64");
				return Response.json({ type: "file", encoding: "base64", content });
			}
		}
		return new Response("contents with a secret", { status: 404 });
	});
	try {
		await Bun.write(command, `#!/bin/bash
set -euo pipefail
[[ "$1 $2" == "attestation verify" ]]
[[ "$*" == *"--repo ${bj} --signer-workflow ${bj}/${bjWorkflow} --source-ref refs/heads/main"* ]]
[[ "$*" == *"--source-digest ${first.release} --signer-digest ${first.release}"* ||
   "$*" == *"--source-digest ${second.release} --signer-digest ${second.release}"* ]]
[[ "$*" == *"--deny-self-hosted-runners --format json --bundle ${bundle}" ]]
[[ "$(cat "$3")" == "${digest}  better-judge.tgz" ]]
echo '[{"verificationResult":{"statement":{"subject":[{"digest":{"sha256":"${digest}"}}]}}}]'
`);
		await chmod(command, 0o700);
		process.env["PATH"] = `${temp}:${originalPath ?? ""}`;

		for (const proof of releases) {
			expect(await verifyPublicPackage(proof, temp, bundle)).toContain(`/repos/${bj}/attestations/sha256:`);
		}
		await expect(verifyPublicPackage({ ...first, version: second.version }, temp, bundle))
			.rejects.toThrow("версия 0.1.1 не совпадает с версией сборки 2.3.4");
		await expect(verifyPublicPackage({ ...first, source: second.source }, temp, bundle))
			.rejects.toThrow("первый родитель релизного коммита");
		await expect(verifyPublicPackage({ ...first, digest: "0".repeat(64) }, temp, bundle))
			.rejects.toThrow("Проверка аттестации");

		api.mockImplementation(async (input) =>
			String(input).endsWith(`/commits/${first.release}`)
				? Response.json({ sha: first.release, parents: [{ sha: first.source }] })
				: new Response("contents with a secret", { status: 404 }),
		);
		const failure = verifyPublicPackage(first, temp, bundle);
		await expect(failure).rejects.toThrow("HTTP 404");
		await expect(failure).rejects.not.toThrow("secret");
	} finally {
		api.mockRestore();
		if (originalPath === undefined) delete process.env["PATH"];
		else process.env["PATH"] = originalPath;
		await rm(temp, { recursive: true, force: true });
	}
});

test("rejects foreign DNS and accepts DNS case and trailing dot normalization", () => {
	expect(confirmCname(["IAMNALINOR.github.io."])).toBe("iamnalinor.github.io");
	expect(() => confirmCname(["unrelated.github.io"])).toThrow("Проверка CNAME");
});

test("copies the transport error class without a query string or a response body", () => {
	expect(
		cliFailure(
			"HTTP 403 unexpected https://github.com/x?token=secret before response",
			1,
		),
	).toBe("HTTP 403");
	expect(cliFailure("request timed out when retrieving private data", 1)).toBe(
		"истекло время ожидания",
	);
	expect(cliFailure("npm error code E403", 1)).toBe("HTTP 403");
	expect(
		cliFailure("error: GET https://registry.test/path?secret=hidden - 401", 1),
	).toBe("HTTP 401");
	expect(cliFailure("npm error code EINTEGRITY", 1)).toBe("EINTEGRITY");
});

for (const file of [
	"sw.js",
	"bj/runner/sandbox.html",
	"bj/runner/part.gz",
	"bj/curl/libcurl.wasm",
]) {
	test(`rejects substituted bytes in ${file}`, async () => {
		await expect(
			checkFile(
				"https://example.test",
				{ ...source, file, path: "/" + file },
				undefined,
				async () => new Response("changed"),
			),
		).rejects.toThrow("received");
	});
}
