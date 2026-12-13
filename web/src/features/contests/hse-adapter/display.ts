import {
  assumeSanitizedHtml,
  type ContestSession,
  type ContestStatus,
  type ProblemSummary,
  type Statement,
} from "@iamnalinor/better-judge/contract";

import { withoutInlineExamples } from "./examples.ts";

export const assignmentNumber = (name: string) => name.replace(/^\d+-([1-9]\d*)$/u, "$1");

function label<T extends ProblemSummary>(problem: T): T {
  return { ...problem, shortName: assignmentNumber(problem.shortName) };
}

// The catalog reads a contest opened for an account through either of two reads besides the status.
function assignment(status: ContestStatus): ContestStatus {
  return {
    ...status,
    showScores: false,
    problems: status.problems.map((problem) => label(problem)),
  };
}

// Strip only a matching initial heading. Keep the rest of the sanitized HTML byte-for-byte.
function withoutDuplicate(statement: Statement, problem?: ProblemSummary): Statement {
  if (statement.format !== "html" || problem?.title === undefined || problem.title === "") {
    return statement;
  }
  const heading = /^(\s*)<h([1-4])\b[^>]*>([^<]*)<\/h\2>/iu.exec(statement.body);
  if (heading === null) {
    return statement;
  }
  const text = new DOMParser().parseFromString(heading[3] ?? "", "text/html").body.textContent;
  const expected = `Problem ${problem.shortName}: ${problem.title}`;
  if (text.trim().replaceAll(/\s+/gu, " ") !== expected.trim().replaceAll(/\s+/gu, " ")) {
    return statement;
  }
  const body = (heading[1] ?? "") + statement.body.slice(heading[0].length);
  return { ...statement, body: assumeSanitizedHtml(body) };
}

export function displaySession(session: ContestSession): ContestSession {
  const originals = new Map<string, ProblemSummary>();
  const { catalogStatus, readCatalogStatus } = session;
  const displayed: ContestSession = {
    ...session,
    get user() {
      return session.user;
    },
    ...(catalogStatus !== undefined && {
      catalogStatus: async (signal) => assignment(await catalogStatus(signal)),
    }),
    ...(readCatalogStatus !== undefined && {
      readCatalogStatus: async (retry, signal) =>
        assignment(await readCatalogStatus(retry, signal)),
    }),
    status: async (signal) => {
      const status = await session.status(signal);
      for (const problem of status.problems) {
        originals.set(problem.id, problem);
      }
      return assignment(status);
    },
    problem: async (id, signal) => {
      const problem = await session.problem(id, signal);
      originals.set(id, problem);
      return label(problem);
    },
    runs: async (filter, signal) => {
      const runs = await session.runs(filter, signal);
      return runs.map((run) => ({ ...run, showScores: false }));
    },
    run: async (id, signal) => ({
      ...(await session.run(id, signal)),
      showScores: false,
    }),
    statement: async (id, signal) =>
      withoutInlineExamples(
        withoutDuplicate(await session.statement(id, signal), originals.get(id)),
      ),
  };
  // Clarifications may become available after the first full status read.
  return Object.defineProperties(displayed, {
    clars: { enumerable: true, get: () => session.clars },
    standings: { enumerable: true, value: undefined, configurable: true, writable: true },
  });
}
