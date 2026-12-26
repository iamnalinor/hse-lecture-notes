import type { Label } from "./schemas.ts";

/** Markup removed, for plain-text search. */
export const stripTags = (html: string): string =>
  html
    .split("<")
    .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
    .join(" ");

/**
Study reading speed, words of prose per minute. Sources:
- IReST (Trauzettel-Klosinski & Dietz 2012, IOVS, Table 2): Russian is read aloud at 184 wpm; Table 1:
  a Russian text needs about 0.82 times the words of the same English one (126.5 vs 153.5 words per text).
- Brysbaert 2019 (J. Memory & Language): 238 wpm silent for English non-fiction. Scaled to Russian
  (words in Russian are longer, a text has fewer of them): 238 * 0.82 = about 195 wpm silent.
- Carver's «learning» gear (reading to remember) runs at about 2/3 of the normal speed: 195 * 2/3 = about 130 wpm.
The weights of a formula are our estimate, not measured: an inline one costs as much as two words,
a display one as ten (it is read, parsed and often checked on paper).
*/
const WORDS_PER_MINUTE = 130;
const INLINE_FORMULA_WORDS = 2;
const DISPLAY_FORMULA_WORDS = 10;

/** `<span class="math inline|display">TeX source</span>`: the source is escaped text, so it holds no tags. */
const INLINE_MATH_RE = /<span\s+class="math inline">[^<]*<\/span>/gu;
const DISPLAY_MATH_RE = /<span\s+class="math display">[^<]*<\/span>/gu;
const BLOCK_TAGS = new Set(
  "p li ul ol h1 h2 h3 h4 h5 h6 div br tr td th dd dt dl section figure figcaption blockquote pre details summary".split(
    " ",
  ),
);

/** Text of a document with the markup removed: a block tag separates words, an inline one (`<em>`, `<a>`) does not. */
const proseText = (html: string): string =>
  html
    .split("<")
    .map((part, index) => {
      if (index === 0) {
        return part;
      }
      const end = part.indexOf(">");
      const name = part.slice(0, end).replace(/^\//u, "").split(/[\s/]/u, 1)[0] ?? "";
      return `${BLOCK_TAGS.has(name.toLowerCase()) ? " " : ""}${part.slice(end + 1)}`;
    })
    .join("");

/** Rough reading time of an HTML document, in whole minutes: prose words plus the weight of the formulas. */
export const readingMinutes = (html: string): number => {
  // Spread, not `.toArray()`: iterator helpers are missing before Safari 18.4.
  const inline = [...html.matchAll(INLINE_MATH_RE)].length;
  const display = [...html.matchAll(DISPLAY_MATH_RE)].length;
  const text = proseText(html.replaceAll(INLINE_MATH_RE, "").replaceAll(DISPLAY_MATH_RE, ""));
  const words = text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  const total = words + inline * INLINE_FORMULA_WORDS + display * DISPLAY_FORMULA_WORDS;
  return Math.ceil(total / WORDS_PER_MINUTE);
};

/** Selects the Russian plural form. Fractions take the genitive singular and sign is ignored. */
export const plural = (n: number, forms: readonly [string, string, string]): string => {
  if (!Number.isSafeInteger(n)) {
    return forms[1];
  }
  const tens = Math.abs(n) % 100;
  if (tens >= 11 && tens <= 14) {
    return forms[2];
  }
  const ones = Math.abs(n) % 10;
  if (ones === 1) {
    return forms[0];
  }
  return ones >= 2 && ones <= 4 ? forms[1] : forms[2];
};

const KB = 1024;
const MB = KB * KB;
const ONE_DECIMAL = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export const formatSize = (bytes: number): string =>
  bytes < MB
    ? `${String(Math.max(1, Math.round(bytes / KB)))} КБ`
    : `${ONE_DECIMAL.format(bytes / MB)} МБ`;

export type TexPart = { readonly kind: "math" | "text"; readonly value: string };

/** «Теорема 4.3 (разложение Лапласа)»; the title may hold `$…$`. */
export const labelHeading = ({ name, number, title }: Label): string =>
  [name, number, ...(title === "" ? [] : [`(${title})`])].join(" ");

/** Plain text with inline `$…$` formulas (label titles in `index.json`) split into parts. */
export const splitTex = (text: string): readonly TexPart[] =>
  text
    .split(/(\$[^$]+\$)/u)
    .filter((part) => part !== "")
    .map((part) =>
      part.length > 2 && part.startsWith("$") && part.endsWith("$")
        ? { kind: "math", value: part.slice(1, -1) }
        : { kind: "text", value: part },
    );

/** Punctuation that stays on the line of the formula right before it (pipeline/filters/notes.lua does the same). */
const GLUED_PUNCTUATION = /^[.,;:!?)»…]+/u;

/** Splits off the punctuation that opens `text` and must not wrap away from a formula before it. */
export const splitGluedPunctuation = (text: string): readonly [glued: string, rest: string] => {
  const glued = GLUED_PUNCTUATION.exec(text)?.[0] ?? "";
  return [glued, text.slice(glued.length)];
};
