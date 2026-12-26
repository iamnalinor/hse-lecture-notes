const BLOCK_END = /<\/(?:li|p)>/u;
const DISPLAY_MATH = /<span\s+class="math display">[^<]*<\/span>/gu;
const INLINE_MATH = /<span\s+class="math inline">[^<]*<\/span>/gu;
const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&quot;": '"',
};

/** Paragraphs of a build fragment as plain text, formulas left out: enough to hold its place and to be found by a page search. */
export const plainParagraphs = (html: string): readonly string[] =>
  html
    .split(BLOCK_END)
    .map((block) =>
      block
        .replaceAll(DISPLAY_MATH, "\n\u{A0}\n\u{A0}\n")
        .replaceAll(INLINE_MATH, "\u{A0}".repeat(6))
        .replaceAll(/<br\s*\/?>\n?/gu, "\n")
        .replaceAll(/<[^<>]+>/gu, "")
        .replaceAll(/&(?:amp|gt|lt|quot);/gu, (entity) => ENTITIES[entity] ?? entity)
        .replace(/^\n+/u, "")
        // Not `trimEnd`: the no-break spaces at the end hold the place of formulas.
        .replace(/(?<![\n\r\t ])[\n\r\t ]+$/u, ""),
    )
    .filter((text) => text !== "");
