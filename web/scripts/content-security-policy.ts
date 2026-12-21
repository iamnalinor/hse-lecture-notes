import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { FRAGMENT_HEAD } from "../src/domain/fragment-policy.ts";
import { checkFragment } from "./check-fragment.ts";
import { addSubresourceIntegrity } from "./subresource-integrity.ts";

// Only trusted build inputs, never rendered notes or SEO metadata. Hash after Vite substitutes
// BASE_URL and inserts Analytics. The sandbox's srcdoc inherits this policy as well as its own.
const scriptHashes = (html: string): string[] =>
  Array.from(
    html.matchAll(/<script(?: type="importmap")?>([\s\S]*?)<\/script>/gu),
    ([, code = ""]) =>
      `'sha256-${createHash("sha256").update(code.replaceAll(/\r\n?/gu, "\n")).digest("base64")}'`,
  );

// Zod probes Function() when constructing the first schema, even though it recovers from
// the CSP error. Both isolated globals must opt out before their bundled modules evaluate.
const jitless = "globalThis.__zod_globalConfig = { jitless: true };";

const protectSandbox = (html: string): string => {
  const [original] = scriptHashes(html);
  const updated = html.replace("<script>", () => `<script>${jitless}`);
  const [hash] = scriptHashes(updated);
  if (original === undefined || hash === undefined || !html.includes(original)) {
    throw new Error("Missing runner bootstrap or CSP hash");
  }
  return updated.replace(original, () => hash);
};

const resolveApiOrigins = (): readonly string[] => {
  const envUrl = process.env["VITE_CHAT_API_URL"];
  const trimmed = envUrl === undefined ? "" : envUrl.trim();
  const raw = trimmed === "" ? "https://hse-api.nalinor.dev" : trimmed;
  const url = URL.parse(raw);
  if (url === null) {
    return ["https://hse-api.nalinor.dev", "wss://hse-api.nalinor.dev"];
  }
  const wsProtocol = url.protocol === "http:" ? "ws:" : "wss:";
  return [url.origin, `${wsProtocol}//${url.host}`];
};

export const shellPolicy = (hashes: readonly string[]): string => {
  const apiOrigins = resolveApiOrigins().join(" ");
  return [
    "default-src 'self'",
    [
      "script-src 'self' 'wasm-unsafe-eval'",
      "https://challenges.cloudflare.com",
      "https://oauth.telegram.org/js/telegram-login.js",
      "https://www.googletagmanager.com/gtag/js",
      ...hashes,
    ].join(" "),
    "script-src-attr 'none'",
    `connect-src 'self' ${apiOrigins} https://www.google-analytics.com`,
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    // Vite inlines small KaTeX fonts.
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    // KaTeX and Monaco both set inline styles for layout.
    "style-src 'self' 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
};

const protectShell = (shell: string, inlineEntry: string, sandbox: string): string => {
  const prepared = shell.replace("<script>", () => `<script>${jitless}`);
  const hashes = [prepared, inlineEntry, sandbox].flatMap((html) => scriptHashes(html));
  const policy = shellPolicy(hashes);
  const start = /^<!doctype html>\s*<html[^>]*>\s*<head>\s*<meta charset="utf-8" \/>/iu;
  if (!start.test(shell)) {
    throw new Error("Expected charset at the start of the head before installing CSP");
  }
  return prepared.replace(
    start,
    (head) => `${head}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
  );
};

export const readProtectedShells = async (
  dist: URL,
  {
    anchorScript,
    contestEntryScript,
    resourceDiagnostic,
  }: {
    readonly anchorScript: string;
    readonly contestEntryScript: string;
    readonly resourceDiagnostic: string;
  },
): Promise<{ shell: string; contestShell: string }> => {
  const file = Bun.file(new URL("bj/runner/sandbox.html", dist));
  const sandbox = protectSandbox(await file.text());
  await Bun.write(file, sandbox);
  const input = await Bun.file(new URL("index.html", dist)).text();
  const shell = await addSubresourceIntegrity(input, dist, process.env["BASE_PATH"] ?? "/");
  const withDiagnostic = shell.replace(
    '<meta charset="utf-8" />',
    (charset) => `${charset}
    ${resourceDiagnostic}`,
  );
  return {
    shell: protectShell(withDiagnostic, anchorScript, sandbox),
    contestShell: protectShell(withDiagnostic, contestEntryScript, sandbox),
  };
};

export const protectFragments = async (dist: URL): Promise<void> => {
  const fragments = new Bun.Glob("data/**/fragment.html").scan({ cwd: fileURLToPath(dist) });
  for await (const path of fragments) {
    const file = Bun.file(new URL(path, dist));
    const html = await file.text();
    checkFragment(html, path);
    await Bun.write(file, FRAGMENT_HEAD + html);
  }
};
