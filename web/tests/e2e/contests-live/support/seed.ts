/* eslint-disable security/detect-non-literal-fs-filename -- reads the vendored seed copy next to this file */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type SeedProblem = {
  readonly id: string;
  readonly shortName: string;
  readonly name: string;
};

type SeedContest = {
  readonly id: string;
  readonly name: string;
  readonly problems: readonly SeedProblem[];
};

type SeedUser = {
  readonly login: string;
  readonly password: string;
};

type SeedManifest = {
  readonly contests: readonly SeedContest[];
  readonly users: readonly SeedUser[];
};

/**
Verbatim copy of Better Judge's `docker/ejudge/seed/manifest.json` (the single source of test users,
contests and expected capabilities). Keep the copy in sync when the seed changes.
*/
const seedFile = fileURLToPath(new URL("../ejudge-seed.json", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(seedFile, "utf8")) as SeedManifest;

export const seedContest = (name: string): SeedContest => {
  const contest = MANIFEST.contests.find((entry) => entry.name === name);
  if (contest === undefined) {
    throw new Error(`the eJudge seed has no contest named ${name}`);
  }
  return contest;
};

export const seedUser = (login: string): SeedUser => {
  const user = MANIFEST.users.find((entry) => entry.login === login);
  if (user === undefined) {
    throw new Error(`the eJudge seed has no user named ${login}`);
  }
  return user;
};

/* eslint-enable security/detect-non-literal-fs-filename -- paired with the disable above */
