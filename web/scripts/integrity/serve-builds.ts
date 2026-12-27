import path from "node:path";

import { siteData } from "./site-data.ts";

const { resolve, sep } = path;

const [first, second] = process.argv.slice(2);
if (first === undefined || first === "" || second === undefined || second === "") {
  throw new Error("Usage: bun web/scripts/integrity/serve-builds.ts BUILD_A BUILD_B");
}
const state = { contestWorker: "", isRunnerAvailable: false, root: resolve(first) };
/** Runs a command of the two-build test. Returns null for any other request. */
async function fixtureCommand(pathname: string, request: Request) {
  if (request.method !== "POST") {
    return null;
  }
  switch (pathname) {
    case "/__fixture/reset": {
      state.root = resolve(first ?? "");
      state.isRunnerAvailable = false;
      state.contestWorker = "";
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
    case "/__fixture/contest-worker": {
      state.contestWorker = await request.text();
      break;
    }
    default: {
      return null;
    }
  }
  return new Response(null, { status: 204 });
}
/** Responses the test controls. Requests of a page under the service worker bypass page.route. */
function fixtureResponse(pathname: string) {
  const { contestWorker, isRunnerAvailable } = state;
  if (!isRunnerAvailable && pathname === "/bj/runner/native.json") {
    return new Response("test response that must stay hidden", { status: 404 });
  }
  if (contestWorker !== "" && /^\/assets\/(?:bj\/)?worker-[^/]+\.js$/u.test(pathname)) {
    return new Response(contestWorker, {
      headers: { "Cache-Control": "no-store", "Content-Type": "application/javascript" },
    });
  }
  return Object.hasOwn(siteData, pathname) ? Response.json(siteData[pathname]) : null;
}
async function buildResponse(pathname: string) {
  const { root } = state;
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
}
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 4192,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    return (
      (await fixtureCommand(pathname, request)) ??
      fixtureResponse(pathname) ??
      (await buildResponse(pathname))
    );
  },
});
console.log(`Two-build browser fixture at ${server.url}`);
