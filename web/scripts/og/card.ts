import { renderToString } from "katex";

import { escapeHtml, OG_IMAGE_SIZE, SITE_NAME } from "../../src/domain/seo.ts";

export type Card = {
  readonly brandNote?: string;
  readonly isDocument?: boolean;
  readonly note: string;
  readonly offer?: string;
  readonly symbol?: string | undefined;
  readonly symbolSize?: number;
  readonly title: string;
  readonly titleSize?: number;
};

const fileUrl = (relative: string): string => new URL(relative, import.meta.url).href;

const FONT_WEIGHTS = [400, 600, 900] as const;
const fontFaces = FONT_WEIGHTS.map((weight) => {
  const url = fileUrl(`../../src/styles/fonts/hse-sans-${String(weight)}.woff2`);
  return `@font-face { font-family: "HSE Sans"; font-weight: ${String(weight)}; src: url("${url}"); }`;
}).join("\n");

const STYLE = `
${fontFaces}
* { box-sizing: border-box; margin: 0; }
body {
  width: ${String(OG_IMAGE_SIZE.width)}px; height: ${String(OG_IMAGE_SIZE.height)}px;
  background: #fafaf8; color: #1c1c1e; font-family: "HSE Sans", sans-serif;
  padding: 64px 72px; display: flex; flex-direction: column; position: relative;
}
.brand { display: flex; align-items: center; gap: 20px; font-size: 30px; font-weight: 600; color: #5f5f63; }
.symbol { position: absolute; top: 58px; right: 72px; color: #727276; }
.brand small { font-size: inherit; font-weight: 400; color: #727276; }
h1 { margin-top: auto; max-width: 900px; line-height: 1; font-weight: 900; }
.document h1 {
  max-width: 100%; overflow-wrap: anywhere; text-wrap: balance; flex: none;
}
.note { margin-top: 26px; font-size: 34px; color: #5f5f63; }
.document .note { margin-bottom: auto; }
footer {
  margin-top: 48px; padding-top: 26px; border-top: 2px solid #e4e4e1;
  display: flex; justify-content: space-between; font-size: 28px; color: #5f5f63;
}
footer b { color: #0f2d69; font-weight: 600; }
`;

const symbolHtml = (symbol: string | undefined, size: number): string =>
  symbol === undefined
    ? ""
    : `<div class="symbol" style="font-size: ${String(size)}px">${renderToString(symbol, { throwOnError: true })}</div>`;

const titleHtml = (title: string, isDocument: boolean): string =>
  escapeHtml(
    isDocument
      ? title.replaceAll(
          /(?<=^|\s)([авикосу]|без|во|до|за|из|на|не|об|от|по|под|при|со|над) (?=\S)/giu,
          "$1\u{A0}",
        )
      : title,
  );

export const cardHtml = ({
  isDocument = false,
  brandNote,
  note,
  offer = "",
  symbol,
  symbolSize = 54,
  title,
  titleSize = 92,
}: Card): string => `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<link rel="stylesheet" href="${fileUrl("../../node_modules/katex/dist/katex.min.css")}">
<style>${STYLE}</style></head>
<body${isDocument ? ' class="document"' : ""}>
  <div class="brand"><img src="${fileUrl("../../public/favicon.svg")}" width="64" height="64" alt=""><span>${SITE_NAME} ВШЭ${brandNote === undefined ? "" : ` <small>(${escapeHtml(brandNote)})</small>`}</span></div>
  ${symbolHtml(symbol, symbolSize)}
  <h1 style="font-size: ${String(titleSize)}px">${titleHtml(title, isDocument)}</h1>
  <p class="note">${escapeHtml(note)}</p>
  ${isDocument ? "" : `<footer><b>hse.nalinor.dev</b><span>${escapeHtml(offer)}</span></footer>`}
</body></html>`;
