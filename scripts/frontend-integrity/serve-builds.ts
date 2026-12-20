import { resolve, sep } from "node:path";

import { siteData } from "../../web/tests/e2e/support/site-data.ts";

const [first, second] = process.argv.slice(2);
if (!first || !second)
  throw new Error("Usage: bun scripts/frontend-integrity/serve-builds.ts BUILD_A BUILD_B");
let root = resolve(first);
let isRunnerAvailable = false;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 4192,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/__fixture/reset") {
      root = resolve(first);
      isRunnerAvailable = false;
      return new Response(null, { status: 204 });
    }
    if (request.method === "POST" && pathname === "/__fixture/deploy-b") {
      root = resolve(second);
      return new Response(null, { status: 204 });
    }
    if (request.method === "POST" && pathname === "/__fixture/restore-runner") {
      isRunnerAvailable = true;
      return new Response(null, { status: 204 });
    }
    if (!isRunnerAvailable && pathname === "/bj/runner/native.json") {
      return new Response("test response that must stay hidden", { status: 404 });
    }
    // Service worker requests bypass page.route after the update takes control.
    if (Object.hasOwn(siteData, pathname)) return Response.json(siteData[pathname]);
    const filename = resolve(
      root,
      "." + decodeURIComponent(pathname) + (pathname.endsWith("/") ? "index.html" : ""),
    );
    if (!filename.startsWith(root + sep)) return new Response(null, { status: 400 });
    const asset = Bun.file(filename);
    if (await asset.exists())
      return new Response(asset, { headers: { "Cache-Control": "no-store" } });
    return new Response(Bun.file(resolve(root, "404.html")), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
});
console.log(`Two-build browser fixture at ${server.url}`);
