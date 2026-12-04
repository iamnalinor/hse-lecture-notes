import type { SitePage } from "../src/domain/seo.ts";

import { COURSES } from "../src/domain/courses.ts";
import { type Hop, movedRoutes } from "./site-pages.ts";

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
Every rename in the output of `git log --diff-filter=R --name-status`, newest first, one per line
`R<similarity>\t<old>\t<new>`. When one old path was renamed twice (its name was taken up by
another file), both renames stay: their order tells which file each belongs to.
*/
export const parseRenames = (log: string): readonly Hop[] => {
  const hops: Hop[] = [];
  for (const line of log.split("\n")) {
    const match = /^R\d+\t([^\t]+)\t([^\t]+)$/u.exec(line);
    const older = match?.[1];
    const path = match?.[2];
    if (older !== undefined && path !== undefined) {
      hops.push([older, path]);
    }
  }
  return hops;
};

/** A page route as the sources produce it: lowercase Latin letters, digits, underscores and hyphens per segment. */
const isRoute = (route: string): boolean =>
  route.split("/").every((segment) => /^[a-z0-9_-]+$/u.test(segment));

/** A route of any other form (an encoded `..` for one) must not become a file path or a link. */
const checked = (move: Move): Move => {
  if (!isRoute(move.from) || !isRoute(move.to)) {
    throw new Error(`a move between routes of an unexpected form: ${move.from} → ${move.to}`);
  }
  return move;
};

/**
Every move that gets a redirect page: the hand-written ones and those of the rename history.
A route that is live now keeps its page; one already covered by a hand-written move gets none
from git.
*/
export const redirectMoves = (
  hops: readonly Hop[],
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
    .filter(([from]) => !legacy.has(from))
    .map(([from, to]) => ({ from, to }));
  // A live page keeps its route, whichever move claims it.
  return [...legacyMoves, ...fromGit]
    .filter(({ from }) => !live.has(from))
    .map((move) => checked(move));
};
