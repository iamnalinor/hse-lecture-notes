import { parseChatBlocks, scanInlinePieces } from "./markdown-parse.ts";

export const normalizeAnswerQuote = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

const normalizeInlineMath = (text: string): string =>
  text.replaceAll(/\$([^$]+)\$/gu, (_match, value: string) => `$${value.trim()}$`);

const inlineText = (text: string): string =>
  scanInlinePieces(text)
    .map((piece) => {
      if (piece.kind === "plain") {
        return normalizeInlineMath(piece.text);
      }
      const { span } = piece;
      if (span.kind === "code") {
        return span.text;
      }
      return "label" in span ? normalizeInlineMath(span.label) : inlineText(span.text);
    })
    .join("");

export const visibleAnswerText = (answer: string): string =>
  parseChatBlocks(answer)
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
          return [...block.header, ...block.rows.flat()].map((text) => inlineText(text)).join("");
        }
        case "heading":
        case "paragraph": {
          return inlineText(block.value);
        }
      }
    })
    .join(" ");

export const hasAnswerQuote = (answer: string, quote: string): boolean =>
  normalizeAnswerQuote(visibleAnswerText(answer)).includes(normalizeAnswerQuote(quote));
