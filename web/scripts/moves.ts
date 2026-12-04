import type { SitePage } from "../src/domain/seo.ts";

import { COURSES } from "../src/domain/courses.ts";
import { movedRoutes } from "./site-pages.ts";

export type Move = {
  readonly from: string;
  /** Swaps the old id inside `#anchors` when the page part of the address changed too. */
  readonly hashReplace?: readonly [string, string];
  readonly to: string;
};

/** The moves that predate the git-derived redirect pages. */
export const legacyMoves: readonly Move[] = [
  ...COURSES.flatMap(({ id }): readonly Move[] => [
    { from: `${id}/registry`, to: `${id}/theory` },
    { from: `${id}/glossary`, to: id },
  ]),
  {
    from: "calculus/quiz-o-symbols",
    hashReplace: ["quiz-o-symbols", "quiz_o_symbols"],
    to: "calculus/quiz_o_symbols",
  },
  {
    from: "calculus/quiz-limits",
    hashReplace: ["quiz-limits", "quiz_limits"],
    to: "calculus/quiz_limits",
  },
];

/**
Old path → new path of every rename in the output of `git log --diff-filter=R --name-status`:
one hop per line `R<similarity>\t<old>\t<new>`.
*/
export const parseRenames = (log: string): Map<string, string> => {
  const hops = new Map<string, string>();
  for (const line of log.split("\n")) {
    const match = /^R\d+\t([^\t]+)\t([^\t]+)$/u.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      hops.set(match[1], match[2]);
    }
  }
  return hops;
};

/**
Every move that gets a redirect page: the hand-written ones and those of the rename history.
A route that is live now, or already covered by a hand-written move, gets none from git.
*/
export const redirectMoves = (
  hops: ReadonlyMap<string, string>,
  pages: readonly SitePage[],
): readonly Move[] => {
  const current = new Map(
    pages.flatMap((page) =>
      page.source === undefined ? [] : ([[page.source, page.route]] as const),
    ),
  );
  const legacy = new Set(legacyMoves.map(({ from }) => from));
  const live = new Set(pages.map((page) => page.route));
  const fromGit: readonly Move[] = movedRoutes(hops, current)
    .filter(([from]) => !legacy.has(from) && !live.has(from))
    .map(([from, to]) => ({ from, to }));
  return [...legacyMoves, ...fromGit];
};
