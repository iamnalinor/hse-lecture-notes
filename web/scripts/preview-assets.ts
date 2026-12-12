type Env = {
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
};

/** Serve the sandbox's canonical asset directly so the runner can reject all redirects. */
// eslint-disable-next-line import-x/no-default-export -- Wrangler loads the Worker from its default export.
export default {
  fetch: async (request: Request, { ASSETS }: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/bj/runner/sandbox.html") {
      url.pathname = "/bj/runner/sandbox";
    }
    return await ASSETS.fetch(new Request(url, request));
  },
};
