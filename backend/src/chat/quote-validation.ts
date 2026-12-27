import type { TrackedD1 } from "../db";
import type { QuotePayload } from "../types";

// The web app and the Worker must normalize a quoted answer identically, so they share the module.
/* eslint-disable import-x/no-relative-packages -- see above */
import {
  normalizeAnswerQuote,
  visibleAnswerText,
} from "../../../web/src/shared/chat/messages/answer-quote";
/* eslint-enable import-x/no-relative-packages -- back to the default */
import { findBlockTextForQuote, readDocumentBody } from "../course-repo";
import { defined } from "../defined";
import { isNonEmpty } from "../text";
import { readOwnedFinishedAssistantText } from "./thread-repo";

// =============================================================================
// Quote canonicalization & validation against D1 course materials
// =============================================================================

/**
Canonicalizes Russian + LaTeX quote strings so selections across KaTeX formulas,
newlines, typography dashes/quotes, and block boundaries match the source TeX reliably.
*/
export function normalizeQuoteText(input: string): string {
  const nbsp = "\u{A0}";
  return (
    input
      .normalize("NFKC")
      .replaceAll(/\r\n?/g, "\n")
      .replaceAll(/[«»„“”]/g, '"')
      .replaceAll(/[‘’`]/g, "'")
      .replaceAll(/[—–−]/g, "-")
      .replaceAll(nbsp, " ")
      .replaceAll("$$", "$")
      .replaceAll(/\\\(|\\\)|\\\[|\\\]/g, "$")
      .replaceAll(/\s+/g, " ")
      // eslint-disable-next-line sonarjs/super-linear-regex -- whitespace runs are already collapsed to one space
      .replaceAll(/\s*([.,;:!?()[\]{}])\s*/g, "$1")
      .replaceAll(/\$\s+/g, "$")
      // eslint-disable-next-line sonarjs/super-linear-regex -- whitespace runs are already collapsed to one space
      .replaceAll(/\s+\$/g, "$")
      .trim()
      .toLowerCase()
  );
}

function stripTexMarkupForFallback(input: string): string {
  return normalizeQuoteText(
    input
      .replaceAll(/\\[NZQRCF]\b/g, (m) => m.slice(1))
      .replaceAll(/\\(?:Id|sgn|rk|tr|Mat)\b/g, (m) => m.slice(1))
      .replaceAll(/\\(?:varepsilon|eps)\b/g, "eps")
      .replaceAll(/\\(?:leqslant|leq|le)\b/g, "<=")
      .replaceAll(/\\(?:geqslant|geq|ge)\b/g, ">=")
      .replaceAll(/\\(?:rwv|rw)\{([^{}]*)\}/g, "$1")
      .replaceAll(
        /\\(?:textbf|textit|emph|text|mathrm|mathbf|mathcal|mathbb|operatorname)\{([^{}]*)\}/g,
        "$1",
      )
      // eslint-disable-next-line sonarjs/super-linear-regex -- the input is course material or a length-limited quote
      .replaceAll(/\[([^\]]+)\]\(#[^)]+\)/g, "$1")
      .replaceAll(/\[-?@[^\]]+\]/g, " ")
      .replaceAll(/\*\*([^*]+)\*\*/g, "$1")
      .replaceAll(/\*([^*]+)\*/g, "$1")
      .replaceAll(/(^|\s)_([^_]+)_(?=[\s.,;:!?)]|$)/g, "$1$2")
      .replaceAll(/`([^`]+)`/g, "$1")
      .replaceAll("$", ""),
  );
}

function hasOrderedWordCoverage(haystack: string, needle: string): boolean {
  const words = needle.match(/[a-zа-яё0-9]{3,}/gi) ?? [];
  if (words.length < 3) {
    return false;
  }
  const source = haystack.match(/[a-zа-яё0-9]{3,}/gi) ?? [];
  const required = Math.ceil(words.length * 0.8);
  const firstWords = words.slice(0, Math.min(4, words.length - required + 1));
  // Rendered references and source markup can add words on either side. An unmatched word
  // must not jump to its next occurrence several pages later and lose the rest of the selection.
  const maxWordGap = 8;
  for (let start = 0; start + required <= source.length; start++) {
    const first = firstWords.indexOf(defined(source[start]));
    if (first === -1) {
      continue;
    }
    let position = start + 1;
    let matched = 1;
    for (let i = first + 1; i < words.length && matched + words.length - i >= required; i++) {
      const end = Math.min(position + maxWordGap, source.length);
      const offset = source.slice(position, end).indexOf(defined(words[i]));
      if (offset !== -1) {
        matched++;
        position += offset + 1;
      }
      if (matched >= required) {
        return true;
      }
    }
  }
  return false;
}

function doesContainNormalized(haystack: string, needle: string): boolean {
  if (!isNonEmpty(needle)) {
    return false;
  }
  const normNeedle = normalizeQuoteText(needle);
  if (normNeedle.length < 2) {
    return false;
  }
  const normHaystack = normalizeQuoteText(haystack);
  if (normHaystack.includes(normNeedle)) {
    return true;
  }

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

/** A quote of a previous assistant message must come from a finished message of the caller's own thread. */
export async function isValidAssistantQuote(
  db: TrackedD1,
  threadId: null | string,
  quote: QuotePayload,
  browserId: string,
  telegramId?: number,
): Promise<boolean> {
  if (
    !isNonEmpty(threadId) ||
    typeof quote.messageId !== "string" ||
    !isNonEmpty(quote.messageId) ||
    isNonEmpty(quote.blockId) ||
    isNonEmpty(quote.sectionId)
  ) {
    return false;
  }
  const row = await readOwnedFinishedAssistantText(
    db,
    quote.messageId,
    threadId,
    telegramId === undefined ? { browserId } : { telegramId },
  );
  if (row === null) {
    return false;
  }
  const needle = normalizeAnswerQuote(quote.tex);
  if (needle.length < 2) {
    return false;
  }
  if (normalizeAnswerQuote(row.content_tex).includes(needle)) {
    return true;
  }
  return normalizeAnswerQuote(visibleAnswerText(row.content_tex)).includes(needle);
}

/** A quote of course material must appear in the named block, or anywhere in the document body. */
export async function isValidCourseQuote(
  db: TrackedD1,
  course: string,
  docId: string,
  quote: QuotePayload,
): Promise<boolean> {
  if (!isNonEmpty(quote.tex) || !isNonEmpty(quote.tex.trim())) {
    return false;
  }

  // 1. If a specific blockId is provided, check that block first (1 PK read)
  if (isNonEmpty(quote.blockId)) {
    const block = await findBlockTextForQuote(db, course, docId, quote.blockId);
    if (block?.course === course && block.doc_id === docId) {
      const combined = `${block.title}\n${block.statement_tex}\n${block.proof_tex}`;
      if (doesContainNormalized(combined, quote.tex)) {
        return true;
      }
    }
  }

  // 2. Check the full source document body (covers cross-block selections & plain prose)
  const doc = await readDocumentBody(db, course, docId);
  return doc !== null && doesContainNormalized(doc.body_tex, quote.tex);
}
