import { splitTex } from "#web/domain/text.ts";

import { parseChatBlocks, scanInlinePieces } from "./markdown-parse.ts";

const normalize = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

const normalizeInlineMath = (text: string): string =>
  splitTex(text)
    .map(({ kind, value }) => (kind === "math" ? `$${value.trim()}$` : value))
    .join("");

const inlineText = (text: string) =>
  scanInlinePieces(text)
    .map((piece) => {
      if (piece.kind === "plain") {
        return normalizeInlineMath(piece.text);
      }
      const { span } = piece;
      if (span.kind === "code") {
        return span.text;
      }
      return normalizeInlineMath(span.kind === "ref" ? span.label : span.text);
    })
    .join("");

export const hasAnswerQuote = (answer: string, quote: string): boolean => {
  const needle = normalize(quote);
  if (normalize(answer).includes(needle)) {
    return true;
  }
  const visible = parseChatBlocks(answer)
    .map((block) => {
      switch (block.kind) {
        case "code": {
          return block.value;
        }
        case "display-math": {
          return `$${block.value.trim()}$`;
        }
        case "list": {
          return block.items.map((text) => inlineText(text)).join(" ");
        }
        case "table": {
          return [...block.header, ...block.rows.flat()].map((text) => inlineText(text)).join(" ");
        }
        case "heading":
        case "paragraph": {
          return inlineText(block.value);
        }
      }
    })
    .join(" ");
  return normalize(visible).includes(needle);
};
