import { findBlockTextForQuote, readDocumentBody } from "../course-repo";
import type { TrackedD1 } from "../db";
import type { QuotePayload } from "../types";
import { readOwnedFinishedAssistantText } from "./thread-repo";

// =============================================================================
// Quote canonicalization & validation against D1 course materials
// =============================================================================

/**
 * Canonicalizes Russian + LaTeX quote strings so selections across KaTeX formulas,
 * newlines, typography dashes/quotes, and block boundaries match the source TeX reliably.
 */
export function normalizeQuoteText(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[«»„“”]/g, '"')
    .replace(/[‘’`]/g, "'")
    .replace(/[—–−]/g, "-")
    .replace(/ /g, " ")
    .replace(/\$\$/g, "$")
    .replace(/\\\(|\\\)|\\\[|\\\]/g, "$")
    .replace(/\s+/g, " ")
    .replace(/\s*([.,;:!?()[\]{}])\s*/g, "$1")
    .replace(/\$\s+/g, "$")
    .replace(/\s+\$/g, "$")
    .trim()
    .toLowerCase();
}

function stripTexMarkupForFallback(input: string): string {
  return normalizeQuoteText(
    input
      .replace(/\\(?:N|Z|Q|R|C|F)\b/g, (m) => m.slice(1))
      .replace(/\\(?:Id|sgn|rk|tr|Mat)\b/g, (m) => m.slice(1))
      .replace(/\\(?:varepsilon|eps)\b/g, "eps")
      .replace(/\\(?:leqslant|leq|le)\b/g, "<=")
      .replace(/\\(?:geqslant|geq|ge)\b/g, ">=")
      .replace(/\\(?:rwv|rw)\{([^{}]*)\}/g, "$1")
      .replace(
        /\\(?:textbf|textit|emph|text|mathrm|mathbf|mathcal|mathbb|operatorname)\{([^{}]*)\}/g,
        "$1",
      )
      .replace(/\[([^\]]+)\]\(#[^)]+\)/g, "$1")
      .replace(/\[-?@[^\]]+\]/g, " ")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/(^|\s)_([^_]+)_(?=\s|[.,;:!?)]|$)/g, "$1$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\$/g, ""),
  );
}

function hasOrderedWordCoverage(haystack: string, needle: string): boolean {
  const words = needle.match(/[a-zа-яё0-9]{3,}/gi) ?? [];
  if (words.length < 3) return false;
  const source = haystack.match(/[a-zа-яё0-9]{3,}/gi) ?? [];
  const required = Math.ceil(words.length * 0.8);
  const firstWords = words.slice(0, Math.min(4, words.length - required + 1));
  // Rendered references and source markup can add words on either side. An unmatched word
  // must not jump to its next occurrence several pages later and lose the rest of the selection.
  const maxWordGap = 8;
  for (let start = 0; start + required <= source.length; start++) {
    const first = firstWords.indexOf(source[start]!);
    if (first === -1) continue;
    let position = start + 1;
    let matched = 1;
    for (let i = first + 1; i < words.length && matched + words.length - i >= required; i++) {
      const end = Math.min(position + maxWordGap, source.length);
      for (let next = position; next < end; next++) {
        if (source[next] === words[i]) {
          matched++;
          position = next + 1;
          break;
        }
      }
      if (matched >= required) return true;
    }
  }
  return false;
}

function containsNormalized(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const normNeedle = normalizeQuoteText(needle);
  if (normNeedle.length < 2) return false;
  const normHaystack = normalizeQuoteText(haystack);
  if (normHaystack.includes(normNeedle)) return true;

  // Fallback for selections that cross KaTeX macro expansions (\N -> \mathbb{N}) or Markdown *emphasis*
  const plainNeedle = stripTexMarkupForFallback(needle);
  const plainHaystack = stripTexMarkupForFallback(haystack);
  if (plainNeedle.length >= 2 && plainHaystack.includes(plainNeedle)) {
    return true;
  }
  if (hasOrderedWordCoverage(plainHaystack, plainNeedle)) {
    return true;
  }
  return false;
}

const normalizeAssistantMath = (text: string): string =>
  text.replaceAll(
    /`[^`]*`|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/gu,
    (raw, inline: string | undefined, display: string | undefined) => {
      const math = inline ?? display;
      return math === undefined ? raw : `$${math.trim()}$`;
    },
  );

const visibleAssistantInline = (text: string): string =>
  text.replaceAll(
    /\$\$([^$]+)\$\$|(\$[^$]+\$)|`([^`]+)`|\[([^\]\n[]+)\]\((?:(?:#|\/)[^)]*|\s*([Hh][Tt][Tt][Pp][Ss]?:\/\/(?:[^()\s]|\([^()\s]*\))+)\s*)\)|\[\[[^|\]]+\|([^\]]+)\]\]|\*\*([^*]+)\*\*|\*(\S(?:[^*]*?\S)?)\*|(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+)(?<!\s)_(?![\p{L}\p{N}_])/gu,
    (raw, display, math, code, link, url, wiki, bold, italic, underscore) => {
      if (display !== undefined) return `$${display.trim()}$`;
      if (url !== undefined && !URL.canParse(url)) return raw;
      if (link !== undefined) {
        return link.replaceAll(/\$([^$]+)\$/gu, (_match: string, tex: string) => `$${tex.trim()}$`);
      }
      return math ?? code ?? wiki ?? visibleAssistantInline(bold ?? italic ?? underscore);
    },
  );

/** The text of an assistant answer as the student sees it, with Markdown stripped. */
function visibleAssistantText(contentTex: string): string {
  return contentTex
    .split("```")
    .map((part, index) => {
      if (index % 2) return part.slice(part.indexOf("\n") + 1);
      const blocks = part.replace(/^ {0,3}#{1,6}[ \t]+|^\s*(?:[-*•]|\d+\.)[ \t]+/gmu, "");
      return visibleAssistantInline(normalizeAssistantMath(blocks));
    })
    .join(" ");
}

// Match the table renderer's row boundaries, keeping escaped, math and code pipes in their cell.
function assistantTableCells(line: string): string[] {
  const tokens = Array.from(
    line.trim().matchAll(/\\\\|\\\||\$[^$]*\$|`[^`]*`|[|$`\\]|[^|$`\\]+/gu),
    ([token]) => token,
  );
  const start = tokens[0] === "|" ? 1 : 0;
  const end = tokens.at(-1) === "|" ? tokens.length - 1 : tokens.length;
  const cells: string[] = [];
  let cell = "";
  for (const token of tokens.slice(start, end)) {
    if (token === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += token === "\\|" ? "|" : token;
    }
  }
  return [...cells, cell.trim()];
}

const normalizeAssistantQuote = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

function readAssistantTable(
  lines: string[],
  index: number,
): null | { cells: string[]; next: number } {
  const header = lines[index];
  const divider = lines[index + 1];
  if (
    header?.includes("|") !== true ||
    divider?.includes("-") !== true ||
    /^ {0,3}#{1,6}(?=[ \t]|$)/u.test(header)
  ) {
    return null;
  }
  const headerCells = assistantTableCells(header);
  const separators = assistantTableCells(divider);
  if (
    separators.length !== headerCells.length ||
    separators.some((cell) => !/^:?-+:?$/u.test(cell))
  ) {
    return null;
  }
  const cells = [...headerCells];
  let next = index + 2;
  for (let line = lines[next]; line?.includes("|") === true; line = lines[next]) {
    const row = assistantTableCells(line);
    cells.push(...headerCells.map((_, column) => row[column] ?? ""));
    next++;
  }
  return { cells, next };
}

const visibleTableCell = (cell: string): string =>
  visibleAssistantText(
    cell.replaceAll(/`[^`]*`|\$([^$]*)\$/gu, (raw, math: string | undefined) =>
      math === undefined ? raw : `$${math.trim()}$`,
    ),
  );

function hasAssistantTableQuoteInProse(prose: string, needle: string): boolean {
  const lines = prose.trim().split("\n");
  let i = 0;
  while (i + 1 < lines.length) {
    const table = readAssistantTable(lines, i);
    i = table?.next ?? i + 1;
    if (table === null) {
      continue;
    }
    const visible = table.cells.map((cell) => visibleTableCell(cell)).join("");
    if (normalizeAssistantQuote(visible).includes(needle)) {
      return true;
    }
  }
  return false;
}

/** Chat extracts display math from prose before looking for tables. */
const splitAssistantProse = (part: string): string[] =>
  part
    .replaceAll(/`[^`]*`|(?<!\\)\\[()[\]]/gu, (token) => {
      if (token.startsWith("`")) {
        return token;
      }
      return token === "\\(" || token === "\\)" ? "$" : "$$";
    })
    .split(/(\$\$[^$]+\$\$)/u);

/** Selection serializes adjacent table cells without separators. Scope that form to rendered tables. */
function hasAssistantTableQuote(contentTex: string, needle: string): boolean {
  return contentTex
    .split("```")
    .some(
      (part, index) =>
        index % 2 === 0 &&
        part.includes("|") &&
        splitAssistantProse(part).some(
          (prose, segment) => segment % 2 === 0 && hasAssistantTableQuoteInProse(prose, needle),
        ),
    );
}

/** A quote of a previous assistant message must come from a finished message of the caller's own thread. */
export async function validateAssistantQuote(
  db: TrackedD1,
  threadId: string | null,
  quote: QuotePayload,
  browserId: string,
  telegramId?: number,
): Promise<boolean> {
  if (
    !threadId ||
    typeof quote.messageId !== "string" ||
    !quote.messageId ||
    quote.blockId ||
    quote.sectionId
  )
    return false;
  const row = await readOwnedFinishedAssistantText(
    db,
    quote.messageId,
    threadId,
    telegramId === undefined ? { browserId } : { telegramId },
  );
  if (!row) return false;
  const needle = normalizeAssistantQuote(quote.tex);
  if (needle.length < 2) return false;
  if (normalizeAssistantQuote(row.content_tex).includes(needle)) return true;
  return (
    normalizeAssistantQuote(visibleAssistantText(row.content_tex)).includes(needle) ||
    hasAssistantTableQuote(row.content_tex, needle)
  );
}

/** A quote of course material must appear in the named block, or anywhere in the document body. */
export async function validateQuoteAgainstCourse(
  db: TrackedD1,
  course: string,
  docId: string,
  quote: QuotePayload,
): Promise<boolean> {
  if (!quote.tex || !quote.tex.trim()) return false;

  // 1. If a specific blockId is provided, check that block first (1 PK read)
  if (quote.blockId) {
    const block = await findBlockTextForQuote(db, course, docId, quote.blockId);
    if (block && block.course === course && block.doc_id === docId) {
      const combined = `${block.title}\n${block.statement_tex}\n${block.proof_tex}`;
      if (containsNormalized(combined, quote.tex)) return true;
    }
  }

  // 2. Check the full source document body (covers cross-block selections & plain prose)
  const doc = await readDocumentBody(db, course, docId);
  if (!doc) return false;
  return containsNormalized(doc.body_tex, quote.tex);
}
