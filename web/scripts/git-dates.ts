import { fileURLToPath } from "node:url";

import type { SourceDates } from "./site-pages.ts";

const CONTENT_DIRS = ["notes", "theory", "prep", "pud", "legal", "extra"];

const changedSource = (change: string) => {
  const [status = "", from = "", to = from] = change.split("\t", 3);
  const file = to.replace(/^content\//u, "");
  // Old and new paths together let git pair the move into content/ as a rename; it is not an edit.
  return status === "D" || (file === from && status.startsWith("R")) ? undefined : file;
};
/** First and last commit date of every source, from one `git log` over the content folders. */
export const gitDates = (repo: URL): Map<string, SourceDates> => {
  const git = (...args: string[]): string =>
    Bun.spawnSync(["git", ...args], { cwd: fileURLToPath(repo) }).stdout.toString();
  const dates = new Map<string, SourceDates>();
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") {
    console.warn("git history is shallow or missing: pages get no dates");
    return dates;
  }
  const log = git(
    "log",
    "--format=%x00%cI",
    "--name-status",
    "--",
    ...CONTENT_DIRS.flatMap((dir) => [`content/${dir}`, dir]),
  );
  // Newest commit first: the first date seen is the last change, the last one seen is the creation.
  for (const commit of log.split("\0").slice(1)) {
    const [date = "", ...changes] = commit.split("\n").filter((line) => line !== "");
    const files = changes
      .map((change) => changedSource(change))
      .filter((file) => file !== undefined);
    for (const file of files) {
      dates.set(file, { created: date, modified: dates.get(file)?.modified ?? date });
    }
  }
  return dates;
};
