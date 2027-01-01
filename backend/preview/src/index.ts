/**
hse-preview.nalinor.dev: one domain for the site previews of all pull requests.

- `/pr-<N>/…` is normally not seen here: `pr-preview.yml` deploys the Worker `hse-preview-pr-<N>` with
  the route `hse-preview.nalinor.dev/pr-<N>/*`, which runs in front of this Custom Domain and serves
  the static files without invoking any script. A request that still reaches this router has no
  preview: the PR is closed, comes from a fork or its preview is still being built;
- `/` → the repository's pull requests;
- `/pr-<N>` → `/pr-<N>/`;
- `/robots.txt` lets everyone in, so AI agents can read a preview before the merge. `X-Robots-Tag:
  noindex` keeps previews out of search (here and in the `_headers` of `pr-preview.yml`): a search
  engine has to fetch a page to see it, so a `Disallow` would only hide the header;
- the rest → 404.

One origin for every PR: Telegram Login, Turnstile and the chat API's ALLOWED_ORIGINS list it once.
*/
export const PULLS_URL = "https://github.com/iamnalinor/hse-lecture-notes/pulls";
// eslint-disable-next-line security/detect-unsafe-regex -- a bounded number and one optional tail, no backtracking
const PR_PATH = /^\/pr-([1-9]\d{0,5})(\/.*)?$/u;

const text = (status: number, body: string): Response =>
  new Response(body, {
    status,
    headers: {
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

export function respond(url: URL): Response {
  if (url.pathname === "/") {
    return Response.redirect(PULLS_URL, 302);
  }
  if (url.pathname === "/robots.txt") {
    return text(200, "User-agent: *\nAllow: /\n");
  }
  const match = PR_PATH.exec(url.pathname);
  if (match === null) {
    return text(404, `Нет такого превью. Открытые PR: ${PULLS_URL}`);
  }
  const [, pr, rest] = match;
  // The app's base is /pr-N/: without the slash its router and relative links break.
  return rest === undefined
    ? Response.redirect(`${url.origin}/pr-${pr}/${url.search}`, 301)
    : text(
        404,
        `Превью pr-${pr} нет: PR закрыт, открыт из форка или превью еще собирается. Открытые PR: ${PULLS_URL}`,
      );
}

export default {
  fetch(request: Request): Response {
    return respond(new URL(request.url));
  },
};
