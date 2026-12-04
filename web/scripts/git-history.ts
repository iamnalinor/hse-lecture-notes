import { fileURLToPath } from "node:url";

import type { Hop, SourceDates } from "./site-pages.ts";

import { parseRenames } from "./moves.ts";

/** What `spa-fallback.ts` reads from the repository's git history; a shallow clone has none of it. */

/** The directory of the repository: a path, not the percent-encoded `pathname` of its URL. */
const repo = fileURLToPath(new URL("../../", import.meta.url));

/** stdout of a git command in the repository. A failed command stops the build: an empty log would silently drop dates and redirect pages. */
const git = (...args: string[]): string => {
  const result = Bun.spawnSync(["git", ...args], { cwd: repo });
  if (result.exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed with code ${String(result.exitCode)}: ${result.stderr.toString().trim()}`,
    );
  }
  return result.stdout.toString();
};

const repository = Bun.spawnSync(["git", "rev-parse", "--is-shallow-repository"], { cwd: repo });
/** False for a shallow clone and for a tree without `.git` at all (an archive). */
export const hasHistory =
  repository.exitCode === 0 && repository.stdout.toString().trim() === "false";
if (!hasHistory) {
  console.warn(
    "git history is shallow or missing: pages get no dates and only the hand-written redirect pages",
  );
}

/** First and last commit date of every Markdown source that ever had one, from one `git log` over the content folders. */
export const gitDates = (): Map<string, SourceDates> => {
  const dates = new Map<string, SourceDates>();
  if (!hasHistory) {
    return dates;
  }
  const log = git(
    "log",
    "--format=%x00%cI",
    "--name-only",
    "--",
    "notes",
    "theory",
    "prep",
    "program",
    "legal",
  );
  // Newest commit first: the first date seen is the last change, the last one seen is the creation.
  for (const commit of log.split("\0").slice(1)) {
    const [date = "", ...files] = commit.split("\n").filter((line) => line !== "");
    for (const file of files) {
      const known = dates.get(file);
      dates.set(file, { created: date, modified: known?.modified ?? date });
    }
  }
  return dates;
};

/**
Every rename of a Markdown source in the first-parent history, for the redirect pages
(`parseRenames`); none without history.
*/
export const gitRenames = (): readonly Hop[] =>
  hasHistory
    ? parseRenames(
        git(
          // Not C-quoted paths, so a Cyrillic name of a source still matches.
          "-c",
          "core.quotePath=false",
          "log",
          "--first-parent",
          "HEAD",
          "--diff-filter=R",
          "--name-status",
          "--format=",
          "--",
          "notes",
          "prep",
          "theory",
          "program",
          "legal",
        ),
      )
    : [];
