import { expect, test } from "bun:test";
import { lockedPackage } from "./install-package.ts";
import { checkFile } from "./site-fetch.ts";
import { confirmCname } from "./deployment.ts";
import { cliFailure, confirmInvocation } from "./provenance.ts";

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

test("the old development package is refused by the production lockfile policy", () => {
	const name = "@iamnalinor/better-judge";
	const dependencies = { [name]: "0.0.7" };
	expect(() =>
		lockedPackage(
			{ dependencies },
			{
				workspaces: { "": { dependencies } },
				packages: { [name]: [`${name}@0.0.7`] },
			},
		),
	).toThrow("production требует @iamnalinor/better-judge@0.1.0");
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
