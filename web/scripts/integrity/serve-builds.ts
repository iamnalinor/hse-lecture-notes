import path from "node:path";

import { siteData } from "./site-data.ts";

const { resolve, sep } = path;

const [first, second] = process.argv.slice(2);
if (first === undefined || first === "" || second === undefined || second === "") {
  throw new Error("Usage: bun web/scripts/integrity/serve-builds.ts BUILD_A BUILD_B");
}
const state = { root: resolve(first), isRunnerAvailable: false };
function isFixtureCommand(pathname: string) {
  switch (pathname) {
    case "/__fixture/reset": {
      state.root = resolve(first ?? "");
      state.isRunnerAvailable = false;
      break;
    }
    case "/__fixture/deploy-b": {
      state.root = resolve(second ?? "");
      break;
    }
    case "/__fixture/restore-runner": {
      state.isRunnerAvailable = true;
      break;
    }
    default: {
      return false;
    }
  }
  return true;
}
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 4192,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && isFixtureCommand(pathname)) {
      return new Response(null, { status: 204 });
    }
    const { root, isRunnerAvailable } = state;
    if (!isRunnerAvailable && pathname === "/bj/runner/native.json") {
      return new Response("test response that must stay hidden", { status: 404 });
    }
    // Service worker requests bypass page.route after the update takes control.
    if (Object.hasOwn(siteData, pathname)) {
      return Response.json(siteData[pathname]);
    }
    const filename = resolve(
      root,
      `.${decodeURIComponent(pathname)}${pathname.endsWith("/") ? "index.html" : ""}`,
    );
    if (!filename.startsWith(root + sep)) {
      return new Response(null, { status: 400 });
    }
    const asset = Bun.file(filename);
    if (await asset.exists()) {
      return new Response(asset, { headers: { "Cache-Control": "no-store" } });
    }
    return new Response(Bun.file(resolve(root, "404.html")), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
});
console.log(`Two-build browser fixture at ${server.url}`);
