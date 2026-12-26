import type { TocItem } from "./schemas.ts";

import { hashTarget } from "./hash.ts";

/** A page with lists of theory questions has two tabs: `sec:<prep>:theory` and everything else. */
export type PrepTab = "theory" | "variants";

const theoryId = (prepId: string): string => `sec:${prepId}:theory`;
export const generatorId = (prepId: string): string => `sec:${prepId}:generator`;

/** Kinds of theory questions whose lists are on the page, by the id of their section `sec:<prep>:all-<kind>`. */
export const questionLists = (
  toc: readonly TocItem[],
  prepId: string,
): ReadonlyMap<string, string> => {
  const prefix = `sec:${prepId}:all-`;
  return new Map(
    toc.flatMap(({ id }) => (id.startsWith(prefix) ? [[id, id.slice(prefix.length)]] : [])),
  );
};

/**
The theory section and its subsections, in page order; empty when the page has no lists of questions.
Archived pages have a section with the same id, but their own text in it: they stay in one piece.
*/
const theoryOf = (toc: readonly TocItem[], prepId: string): readonly TocItem[] => {
  const start = toc.findIndex((item) => item.id === theoryId(prepId));
  const top = toc[start];
  if (top === undefined || questionLists(toc, prepId).size === 0) {
    return [];
  }
  const end = toc.findIndex((item, index) => index > start && item.level <= top.level);
  return toc.slice(start, end === -1 ? undefined : end);
};

export const hasTabs = (toc: readonly TocItem[], prepId: string): boolean =>
  theoryOf(toc, prepId).length > 0;

/** The address says which tab is open: a link to any section opens the tab it is in. */
export const tabOfHash = (toc: readonly TocItem[], prepId: string, hash: string): PrepTab => {
  const target = hashTarget(hash);
  return theoryOf(toc, prepId).some((item) => item.id === target) ? "theory" : "variants";
};

export const tabHash = (tab: PrepTab, prepId: string): string =>
  tab === "theory" ? `#${theoryId(prepId)}` : "";

/** What a tab shows: its table of contents, and the sections of the page to hide. The tab's own section has no title. */
export const openTab = (toc: readonly TocItem[], prepId: string, tab: PrepTab) => {
  const theory = theoryOf(toc, prepId);
  const variants = toc.filter((item) => !theory.includes(item));
  const untitled = new Set([theoryId(prepId), generatorId(prepId)]);
  const [shown, hidden] = tab === "theory" ? [theory, variants] : [variants, theory];
  return {
    toc: shown
      .filter((item) => !untitled.has(item.id))
      // The tab stands for the theory section, so the subsections are the top level of its contents.
      .map((item) => (tab === "theory" ? { ...item, level: item.level - 1 } : item)),
    view: { hidden: new Set(hidden.map((item) => item.id)), untitled },
  };
};
