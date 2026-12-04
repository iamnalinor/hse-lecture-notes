/** Static HTML helpers for SEO fallback pages (`fallbackArticle`) and legacy redirect stubs. */

const escapeAttr = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const clauseNumber = (attrs: string): string | undefined =>
  /\bclass="[^"]*\bclause\b[^"]*"/u.test(attrs)
    ? /\bdata-number="([^"]+)"/u.exec(attrs)?.[1]
    : undefined;

const prependClauseNumbers = (html: string): string =>
  html.replaceAll(/<div\b([^>]*)>(?!\s*<p>)/gu, (tag, attrs: string) => {
    const number = clauseNumber(attrs);
    return number === undefined ? tag : `${tag}<p><strong>${number}.</strong></p>`;
  });

const injectClauseNumbersIntoParagraphs = (html: string): string =>
  html.replaceAll(/<div\b([^>]*)>(\n?)<p>/gu, (tag, attrs: string, nl: string) => {
    const number = clauseNumber(attrs);
    return number === undefined ? tag : `<div${attrs}>${nl}<p><strong>${number}.</strong> `;
  });

const mathmlToLatex = (html: string): string =>
  html.replaceAll(/<math\b([^>]*)>([\s\S]*?)<\/math>/gu, (tag, attrs: string, inner: string) => {
    const tex = /<annotation\s+encoding="application\/x-tex">([\s\S]*?)<\/annotation>/u.exec(
      inner,
    )?.[1];
    if (tex === undefined) {
      return tag;
    }
    const isDisplay = /\bdisplay="block"/u.test(attrs);
    const kind = isDisplay ? "display" : "inline";
    const [open, close] = isDisplay ? ["\\[", "\\]"] : [String.raw`\(`, String.raw`\)`];
    return `<span class="math ${kind}">${open}${tex}${close}</span>`;
  });

/**
The text of a page for its fallback (`data/<route>/fragment.html`, `context/site.md`): formulas stay
LaTeX in `span.math`, wrapped in `\\( \\)` and `\\[ \\]` so an HTML-to-Markdown converter that drops the
class keeps them apart from the prose; links between lectures are relative to `/<route>/` already.
Pictures are relative to the fragment (`fig/<sha1>.svg`), so they get the path to `data/<route>/`
and `loading="lazy"`: a hidden lazy image is never fetched, so browsers that run scripts do not pay
for them. Headings go one level down under the page's `<h1>`.
*/
export const fallbackArticle = (fragment: string, route: string): string => {
  const up = "../".repeat(route.split("/").length);
  return mathmlToLatex(
    injectClauseNumbersIntoParagraphs(prependClauseNumbers(fragment))
      .replaceAll(
        /<img\b([^>]*?\ssrc=")fig\//gu,
        (_src, attributes: string) => `<img loading="lazy"${attributes}${up}data/${route}/fig/`,
      )
      .replaceAll(
        /<span\s+class="math (inline|display)">([^<]*)<\/span>/gu,
        // Pandoc wraps lines inside tags too: `<span\nclass="math inline">`.
        (_math, kind: string, tex: string) => {
          const [open, close] =
            kind === "inline" ? [String.raw`\(`, String.raw`\)`] : ["\\[", "\\]"];
          return `<span class="math ${kind}">${open}${tex}${close}</span>`;
        },
      )
      .replaceAll(
        /<(\/?)h([1-5])\b/gu,
        (_tag, close: string, level: string) => `<${close}h${String(Number(level) + 1)}`,
      ),
  );
};

/** Static redirect page for moved routes so GitHub Pages stops serving HTTP 404 on old indexed links. */
export const buildRedirectHtml = (
  targetUrl: string,
  siteName: string,
  hashReplace?: readonly [string, string],
): string => {
  const href = escapeAttr(targetUrl);
  const hashExpr =
    hashReplace === undefined
      ? "location.hash"
      : `location.hash.replaceAll(${JSON.stringify(hashReplace[0])}, ${JSON.stringify(hashReplace[1])})`;
  return [
    "<!doctype html>",
    '<html lang="ru">',
    "  <head>",
    '    <meta charset="utf-8" />',
    '    <meta name="robots" content="noindex" />',
    `    <link rel="canonical" href="${href}" />`,
    `    <meta http-equiv="refresh" content="0; url=${href}" />`,
    `    <title>Перенаправление — ${siteName}</title>`,
    `    <script>location.replace(${JSON.stringify(targetUrl)} + location.search + ${hashExpr});</script>`,
    "  </head>",
    `  <body><p>Страница переехала: <a href="${href}">${href}</a>.</p></body>`,
    "</html>",
    "",
  ].join("\n");
};
