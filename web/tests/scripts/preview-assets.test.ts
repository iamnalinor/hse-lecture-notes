import { describe, expect, it } from "vitest";

import previewAssets from "../../scripts/preview-assets.ts";

/** Static assets of a preview: `files` maps a request path to its body, the rest is a 404. */
const assets = (files: Readonly<Record<string, string>>) => ({
  fetch: (request: Request) => {
    const body = files[new URL(request.url).pathname];
    return Promise.resolve(
      body === undefined ? new Response("404 page", { status: 404 }) : new Response(body),
    );
  },
});

const files = {
  "/pr-7/bj/runner/sandbox": "sandbox",
  "/pr-7/shell": "shell",
  "/pr-7/ejudge/": "catalog",
};
const env = { ASSETS: assets(files), BASE_PATH: "/pr-7/" };
const get = async (path: string) =>
  await previewAssets.fetch(new Request(`https://hse-preview.nalinor.dev${path}`), env);

describe("preview assets under a PR prefix", () => {
  it("serves the runner sandbox without the redirect the runner rejects", async () => {
    const response = await get("/pr-7/bj/runner/sandbox.html");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("sandbox");
  });

  it("answers dynamic judge paths with the neutral shell and keeps existing pages", async () => {
    expect(await (await get("/pr-7/ejudge/2/A/?test=1")).text()).toBe("shell");
    expect(await (await get("/pr-7/ejudge")).text()).toBe("shell");
    expect(await (await get("/pr-7/ejudge/")).text()).toBe("catalog");
  });

  it("leaves other misses to the 404 page", async () => {
    const response = await get("/pr-7/unknown/");
    expect(response.status).toBe(404);
    expect(await (await get("/ejudge/2/A/")).text()).toBe("404 page");
  });
});
