type QuoteSection = { readonly kind: "prose" | "quote"; readonly text: string };

// Match protected spans before looking for quote markers within them.
const fencedCode = /```.*?(?:```|$)/su;
const inlineCode = /`[^`]+`/u;
const inlineMath = /(?<![\\$])\$(?!\$)[^$]+\$(?!\$)/u;
const texInlineMath = /(?<!\\)\\\(.*?(?<!\\)\\\)/su;
const displayMath = /\$\$[^$]+\$\$/u;
const texDisplayMath = /(?<!\\)\\\[.*?(?<!\\)\\\]/su;
// eslint-disable-next-line security/detect-unsafe-regex -- The repetitions are line-bound and there is no suffix to force retries.
const quoteLines = /((?:(?<=^|[\r\n]) {0,3}>(?!=)[^\r\n]*\r?\n?)+)/u;

// eslint-disable-next-line security/detect-non-literal-regexp -- Combine fixed patterns to match them in source order.
const sectionPattern = new RegExp(
  [fencedCode, inlineCode, displayMath, texDisplayMath, inlineMath, texInlineMath, quoteLines]
    .map((pattern) => pattern.source)
    .join("|"),
  "gsu",
);

/** Split on explicitly marked quote lines, skipping markers inside code and math. */
export function* splitBlockquotes(source: string): Generator<QuoteSection> {
  // eslint-disable-next-line functional/no-let -- Track the end of the last quote in one pass.
  let start = 0;
  for (const match of source.matchAll(sectionPattern)) {
    const quote = match[1];
    if (quote === undefined) {
      continue;
    }
    yield { kind: "prose", text: source.slice(start, match.index) };
    yield { kind: "quote", text: quote.replaceAll(/^ {0,3}>[ \t]?/gmu, "") };
    start = match.index + quote.length;
  }
  yield { kind: "prose", text: source.slice(start) };
}

export const unwrapBlockquotes = (source: string): string =>
  Array.from(splitBlockquotes(source), ({ kind, text }) =>
    kind === "quote" ? unwrapBlockquotes(text) : text,
  ).join("");
