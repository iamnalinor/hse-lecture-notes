import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { webPath } from "./integrity-paths.ts";

const placeholderOrigin = "https://local.invalid";

export async function addSubresourceIntegrity(
  html: string,
  dist: URL,
  base: string,
): Promise<string> {
  const cwd = fileURLToPath(dist);
  const integrity = new Map<string, string>();
  const entries = new Bun.Glob("assets/**/*").scanSync({ cwd });
  const assets = [...entries].toSorted((a, b) => a.localeCompare(b, "en"));
  for (const file of assets) {
    if (!/\.(?:[cm]?js|css)$/u.test(file)) {
      continue;
    }
    const bytes = await Bun.file(path.join(cwd, file)).arrayBuffer();
    integrity.set(
      base.slice(0, -1) + webPath(file),
      `sha384-${createHash("sha384").update(Buffer.from(bytes)).digest("base64")}`,
    );
  }

  const pin = (element: HTMLRewriterTypes.Element, attribute: "href" | "src") => {
    const reference = element.getAttribute(attribute);
    if (reference === null) {
      return;
    }
    const url = new URL(reference, placeholderOrigin + base);
    if (url.origin !== placeholderOrigin) {
      return;
    }
    const digest = integrity.get(url.pathname);
    if (digest === undefined) {
      throw new Error(`Missing SRI input: ${url.pathname}`);
    }
    element.setAttribute("integrity", digest);
  };

  const imports = Object.fromEntries([...integrity].filter(([url]) => /\.[cm]?js$/u.test(url)));
  const importMap = JSON.stringify({ integrity: imports }).replaceAll("<", "\\u003c");
  const rewrite = new HTMLRewriter()
    // Import maps must be encountered before module scripts and modulepreloads.
    .on("meta[charset]", {
      element: (element) => {
        element.after(`<script type="importmap">${importMap}</script>`, { html: true });
      },
    })
    .on("script[src]", {
      element: (element) => {
        pin(element, "src");
      },
    })
    .on('link[rel="stylesheet"], link[rel="modulepreload"]', {
      element: (element) => {
        pin(element, "href");
      },
    });
  return await rewrite.transform(new Response(html)).text();
}
