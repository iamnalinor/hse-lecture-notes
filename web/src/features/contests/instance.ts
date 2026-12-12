import type { InstanceRef } from "@iamnalinor/better-judge/contract";

/** The only eJudge the site talks to in production. */
const PRODUCTION_ORIGIN = "https://contest.solutions";

/**
Production is always `contest.solutions`. The dev server (and so the local preview, `bun run dev:contests`) may point
at a local Docker eJudge through `VITE_CONTESTS_EJUDGE_ORIGIN`; a build never reads it (`import.meta.env.DEV` is
a constant there and the branch is dropped; `tests/features/contests/production-origin.test.ts` checks the bundle).
*/
export const contestInstance = (): InstanceRef => {
  const local = import.meta.env.DEV
    ? (import.meta.env as Record<string, string | undefined>)["VITE_CONTESTS_EJUDGE_ORIGIN"]
    : undefined;
  return { entryPath: "/cgi-bin/new-client", origin: local ?? PRODUCTION_ORIGIN };
};

/**
The dev stand has no catalog (that comes with the HSE adapter): the contest it opens is named here, so the list
leads to its sign-in instead of asking for a link. Dev only, like the origin; production has none.
*/
export const devDefaultContestId = (): string | undefined =>
  import.meta.env.DEV
    ? (import.meta.env as Record<string, string | undefined>)["VITE_CONTESTS_DEFAULT_CONTEST_ID"]
    : undefined;
