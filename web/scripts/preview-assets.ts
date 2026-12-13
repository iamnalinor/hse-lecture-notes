type Env = {
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
};

// eslint-disable-next-line import-x/no-default-export -- Wrangler loads the Worker from its default export.
export default {
  fetch: async (request: Request, { ASSETS }: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/bj/runner/sandbox.html") {
      // The runner rejects redirects, so fetch the canonical asset directly.
      url.pathname = "/bj/runner/sandbox";
    }
    const response = await ASSETS.fetch(new Request(url, request));
    if (response.status !== 404 || !/^\/ejudge(?:\/|$)/u.test(url.pathname)) {
      return response;
    }

    // Keep asset redirects and existing pages. Only dynamic judge paths need the neutral shell.
    url.pathname = "/shell";
    return await ASSETS.fetch(new Request(url, request));
  },
};
