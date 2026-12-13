import { type BlockSegment, parseChatBlocks, scanInlinePieces } from "./markdown-parse.ts";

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

const visibleBlockText = (block: BlockSegment): string => {
  switch (block.kind) {
    case "blockquote": {
      return block.children.map((child) => visibleBlockText(child)).join(" ");
    }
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
};

export const visibleAnswerText = (answer: string): string =>
  parseChatBlocks(answer)
    .map((block) => visibleBlockText(block))
    .join(" ");

export const hasAnswerQuote = (answer: string, quote: string): boolean =>
  normalizeAnswerQuote(visibleAnswerText(answer)).includes(normalizeAnswerQuote(quote));
