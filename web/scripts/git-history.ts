import { fileURLToPath } from "node:url";

import type { SourceDates } from "./site-pages.ts";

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

export const hasHistory = git("rev-parse", "--is-shallow-repository").trim() === "false";

/** First and last commit date of every Markdown source, from one `git log` over the content folders. */
export const gitDates = (): Map<string, SourceDates> => {
  const dates = new Map<string, SourceDates>();
  if (!hasHistory) {
    console.warn("git history is shallow or missing: pages get no dates");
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
export const gitRenames = (): ReadonlyMap<string, string> =>
  hasHistory
    ? parseRenames(
        git(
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
    : new Map<string, string>();
