import { expect, spyOn, test } from "bun:test";
import { Buffer } from "node:buffer";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lockedPackage } from "./install-package.ts";
import { checkFile } from "./site-fetch.ts";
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

test("uses 304 only for a recent strong validator of the same large runner file", async () => {
	const part = {
		...source,
		path: "/bj/runner/native.clang.0123456789abcdef.gz",
		file: "bj/runner/native.clang.0123456789abcdef.gz",
	};
	const cached = {
		digest,
		etag: '"verified"',
		readAt: Date.now(),
		length: 4 * 1024 ** 2,
	};
	const request = async (_url: string, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		return headers.has("If-None-Match")
			? new Response(null, { status: 304, headers: { etag: cached.etag } })
			: new Response("expected");
	};
	expect(
		(await checkFile("https://example.test", part, cached, request)).status,
	).toBe(304);
	expect(
		(
			await checkFile(
				"https://example.test",
				part,
				{ ...cached, readAt: 0 },
				request,
			)
		).status,
	).toBe(200);
	expect(
		(
			await checkFile(
				"https://example.test",
				part,
				{ ...cached, etag: 'W/"weak"' },
				request,
			)
		).status,
	).toBe(200);
	expect(
		(
			await checkFile(
				"https://example.test",
				part,
				{ ...cached, digest: "0".repeat(64) },
				request,
			)
		).status,
	).toBe(200);
});

test("re-downloads on a dubious 304 and detects bytes that no longer match", async () => {
	const file = "bj/runner/native.clang.0123456789abcdef.gz";
	const request = async (_url: string, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		return headers.has("If-None-Match")
			? new Response(null, { status: 304, headers: { etag: '"different"' } })
			: new Response("changed");
	};
	await expect(
		checkFile(
			"https://example.test",
			{ ...source, file, path: "/" + file },
			{ digest, etag: '"verified"', readAt: Date.now(), length: 4 * 1024 ** 2 },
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
	const api = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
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
