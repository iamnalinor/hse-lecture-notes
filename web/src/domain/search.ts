import type { LabelIndex, SearchEntry } from "./schemas.ts";

import { isCourseDoc } from "./course-docs.ts";
import { LEGAL_SCOPE } from "./legal.ts";
import { paths } from "./paths.ts";
import { isPrepId } from "./preps.ts";
import { PUD_SCOPE } from "./pud.ts";
import { splitTex } from "./text.ts";

/** A snippet of document text: formulas stay TeX, `mark` is a matched word. */
export type SnippetPart = { readonly kind: "mark" | "math" | "text"; readonly value: string };

export type SearchHit = {
  readonly anchor: string;
  readonly course: string;
  readonly courseName?: string;
  readonly doc: string;
  readonly heading: string;
  readonly lecture: number;
  readonly snippet: readonly SnippetPart[];
};

/** An entry with its lowercased text computed once per index, not once per keystroke. */
type PreparedEntry = SearchEntry & { readonly headingKey: string; readonly textKey: string };

export type PreparedIndex = {
  readonly byKey: ReadonlyMap<string, PreparedEntry>;
  readonly entries: readonly PreparedEntry[];
};

const MAX_HITS = 30;
const SNIPPET_BEFORE = 40;
const SNIPPET_LENGTH = 160;
const HEADING_WEIGHT = 3;
const MIN_STEM = 4;
const ENDING = 2;
const DIGITS = /^\d+$/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;

const isNumber = (word: string): boolean => {
  const parts = word.split(".");
  return parts.length >= 2 && parts.every((part) => DIGITS.test(part));
};

// Start the trailing match only at the first dot of a run.
const trimDots = (word: string): string => word.replaceAll(/^\.+|(?<=[^.])\.+$/gu, "");

/** Folding Cyrillic yo into ye preserves character offsets in the original text. */
export const normalize = (text: string): string => text.toLowerCase().replaceAll("ё", "е");

const stem = (word: string): string =>
  isNumber(word) || word.length <= MIN_STEM
    ? word
    : word.slice(0, Math.max(MIN_STEM, word.length - ENDING));

export const queryTerms = (query: string): readonly string[] =>
  normalize(query)
    .split(/[^\p{L}\p{N}.]+/u)
    .map((word) => trimDots(word))
    .flatMap((word) => (isNumber(word) ? word : word.split(".")))
    .filter((word) => word !== "")
    .map((word) => stem(word));

const isWordStart = (text: string, at: number): boolean =>
  at === 0 || !WORD_CHAR.test(text.charAt(at - 1));

const isCutNumber = (text: string, term: string, at: number): boolean =>
  isNumber(term) &&
  (/^(?:\d|\.\d)/u.test(text.slice(at + term.length, at + term.length + 2)) ||
    (at >= 2 && /^\d\.$/u.test(text.slice(at - 2, at))));

/** First occurrence of `term` at the start of a word (a number must also not be part of a longer number), or -1. */
const findTerm = (text: string, term: string, from = 0): number => {
  const at = text.indexOf(term, from);
  if (at === -1) {
    return -1;
  }
  return !isCutNumber(text, term, at) && isWordStart(text, at) ? at : findTerm(text, term, at + 1);
};

const firstMatch = (text: string, terms: readonly string[], from = 0): number => {
  const found = terms.map((term) => findTerm(text, term, from)).filter((at) => at !== -1);
  return found.length === 0 ? -1 : Math.min(...found);
};

/** Search key: formulas blanked out (same length), so «x» or «frac» do not match TeX. */
const keyText = (text: string): string =>
  normalize(text).replaceAll(/\$[^$]*\$/gu, (formula) => " ".repeat(formula.length));

const keyOf = (hit: Pick<SearchHit, "anchor" | "course" | "doc">): string =>
  `${hit.course}/${hit.doc}#${hit.anchor}`;

export const prepareIndex = (raw: readonly SearchEntry[]): PreparedIndex => {
  const entries = raw.map((entry) => ({
    ...entry,
    headingKey: keyText(entry.heading),
    textKey: keyText(`${entry.text} ${entry.excerpt ?? ""}`),
  }));
  return { byKey: new Map(entries.map((entry) => [keyOf(entry), entry])), entries };
};

const termScore = (entry: PreparedEntry, term: string): number => {
  if (findTerm(entry.headingKey, term) !== -1) {
    return HEADING_WEIGHT;
  }
  return findTerm(entry.textKey, term) === -1 ? 0 : 1;
};

/** Every word must be found; a word in the heading weighs more than one in the text. */
const scoreOf = (entry: PreparedEntry, terms: readonly string[]): number => {
  const scores = terms.map((term) => termScore(entry, term));
  return scores.includes(0) ? 0 : scores.reduce((sum, score) => sum + score, 0);
};

const wordEnd = (text: string, at: number): number => {
  const rest = text.slice(at).search(/[^\p{L}\p{N}.]/u);
  return rest === -1 ? text.length : at + rest;
};

/** Plain text with the matched words split out as `mark` parts. */
const markTerms = (text: string, terms: readonly string[], from = 0): readonly SnippetPart[] => {
  const at = firstMatch(normalize(text), terms, from);
  if (at === -1) {
    return from < text.length ? [{ kind: "text", value: text.slice(from) }] : [];
  }
  const end = wordEnd(text, at);
  const before: readonly SnippetPart[] =
    at > from ? [{ kind: "text", value: text.slice(from, at) }] : [];
  return [...before, { kind: "mark", value: text.slice(at, end) }, ...markTerms(text, terms, end)];
};

/** `[start, end)` grown so that it never cuts a `$…$` formula in half. */
const widenToFormulas = (text: string, start: number, end: number): readonly [number, number] => {
  const dollars = [...text.matchAll(/\$/gu)].map((match) => match.index);
  const formulas = dollars.flatMap((open, index) =>
    index % 2 === 0 ? [[open, (dollars[index + 1] ?? text.length - 1) + 1] as const] : [],
  );
  const cutStart = formulas.find(([open, close]) => open < start && start < close);
  const cutEnd = formulas.find(([open, close]) => open < end && end < close);
  return [cutStart?.[0] ?? start, cutEnd?.[1] ?? end];
};

export const snippetOf = (text: string, terms: readonly string[]): readonly SnippetPart[] => {
  const first = Math.max(0, firstMatch(keyText(text), terms));
  const [start, end] = widenToFormulas(
    text,
    Math.max(0, first - SNIPPET_BEFORE),
    first + SNIPPET_LENGTH,
  );
  const body = splitTex(text.slice(start, end)).flatMap((part) =>
    part.kind === "math" ? [part] : markTerms(part.value, terms),
  );
  return [
    ...(start > 0 ? [{ kind: "text", value: "…" } as const] : []),
    ...body,
    ...(end < text.length ? [{ kind: "text", value: "…" } as const] : []),
  ];
};

const entryHit = (entry: PreparedEntry, terms: readonly string[]): SearchHit => {
  const excerpt = entry.excerpt ?? entry.text;
  return {
    anchor: entry.anchor,
    course: entry.course,
    ...(entry.course_name !== undefined && { courseName: entry.course_name }),
    doc: entry.doc,
    heading: entry.heading,
    lecture: entry.lecture,
    snippet: excerpt === "" ? [] : snippetOf(excerpt, terms),
  };
};

const numberHits = (
  labels: LabelIndex,
  terms: readonly string[],
  entries: ReadonlyMap<string, PreparedEntry>,
): readonly SearchHit[] => {
  const numbers = new Set(terms.filter((term) => isNumber(term)));
  const words = terms.filter((term) => !isNumber(term));
  return Object.entries(labels).flatMap(([course, byId]) =>
    Object.values(byId)
      .filter((label) => numbers.has(label.number))
      .filter((label) => {
        const name = normalize(`${label.name} ${label.title}`);
        return words.every((word) => findTerm(name, word) !== -1);
      })
      .map((label): SearchHit => {
        const entry = entries.get(`${course}/${label.weekId}#${label.id}`);
        const title = label.title === "" ? "" : ` (${label.title})`;
        return {
          anchor: label.id,
          course,
          doc: label.weekId,
          heading: entry?.heading ?? `${label.name} ${label.number}${title}`,
          lecture: label.lecture,
          snippet: entry === undefined || entry.text === "" ? [] : snippetOf(entry.text, words),
        };
      }),
  );
};

/** Labels by number first, then sections and blocks by score (document order on a tie). */
export const search = (
  { byKey, entries }: PreparedIndex,
  labels: LabelIndex,
  query: string,
): readonly SearchHit[] => {
  const terms = queryTerms(query);
  if (terms.length === 0) {
    return [];
  }
  const byNumber = numberHits(labels, terms, byKey);
  const seen = new Set(byNumber.map((hit) => keyOf(hit)));
  const scored = entries
    .map((entry) => ({ entry, score: scoreOf(entry, terms) }))
    .filter(({ entry, score }) => score > 0 && !seen.has(keyOf(entry)))
    .toSorted((a, b) => b.score - a.score)
    .slice(0, MAX_HITS)
    .map(({ entry }) => entryHit(entry, terms));
  return [...byNumber, ...scored].slice(0, MAX_HITS);
};

export const hitPath = (hit: SearchHit): string => {
  if (hit.course === LEGAL_SCOPE) {
    return paths.legalDoc(hit.doc, hit.anchor === "" ? undefined : hit.anchor);
  }
  if (hit.course === PUD_SCOPE) {
    return paths.pud(hit.doc, hit.anchor);
  }
  if (isCourseDoc(hit.doc)) {
    return paths[hit.doc](hit.course, hit.anchor);
  }
  return isPrepId(hit.doc)
    ? paths.prep(hit.course, hit.doc, hit.anchor)
    : paths.lecture(hit.course, hit.doc, hit.anchor);
};
