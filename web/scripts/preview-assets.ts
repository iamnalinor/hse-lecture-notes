type Env = {
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
  /** The site's base path: `/pr-<N>/` for a PR preview, `/` when the build sits at the root. */
  readonly BASE_PATH?: string;
};

// eslint-disable-next-line import-x/no-default-export -- Wrangler loads the Worker from its default export.
export default {
  fetch: async (request: Request, { ASSETS, BASE_PATH = "/" }: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === `${BASE_PATH}bj/runner/sandbox.html`) {
      // The runner rejects redirects, so fetch the canonical asset directly.
      url.pathname = `${BASE_PATH}bj/runner/sandbox`;
    }
    const response = await ASSETS.fetch(new Request(url, request));
    const judge = `${BASE_PATH}ejudge`;
    const isJudgePath = url.pathname === judge || url.pathname.startsWith(`${judge}/`);
    if (!isJudgePath || response.status !== 404) {
      return response;
    }

    // Keep asset redirects and existing pages. Only dynamic judge paths need the neutral shell.
    url.pathname = `${BASE_PATH}shell`;
    return await ASSETS.fetch(new Request(url, request));
  },
};
