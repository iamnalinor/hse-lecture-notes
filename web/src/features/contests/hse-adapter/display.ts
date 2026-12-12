import {
  assumeSanitizedHtml,
  type ContestSession,
  type ContestSummary,
  type ProblemSummary,
  type Statement,
} from "@iamnalinor/better-judge/contract";

import { withoutInlineExamples } from "./examples.ts";

export const assignmentNumber = (name: string) => name.replace(/^\d+-([1-9]\d*)$/u, "$1");

function label<T extends ProblemSummary>(problem: T): T {
  return { ...problem, shortName: assignmentNumber(problem.shortName) };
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

export function displaySession(
  session: ContestSession,
  catalog: (signal?: AbortSignal) => Promise<readonly ContestSummary[]>,
): ContestSession {
  const originals = new Map<string, ProblemSummary>();
  const { catalogStatus } = session;
  const displayed: ContestSession = {
    ...session,
    ...(catalogStatus !== undefined && {
      catalogStatus: async (signal) => {
        const status = await catalogStatus(signal);
        return { ...status, problems: status.problems.map((problem) => label(problem)) };
      },
    }),
    status: async (signal) => {
      const [status, titles] = await Promise.all([session.status(signal), catalog(signal)]);
      const entry = titles.find(({ ref }) => ref.contestId === status.ref.contestId);
      for (const problem of status.problems) {
        originals.set(problem.id, problem);
      }
      return {
        ...status,
        title: entry?.title ?? status.title,
        problems: status.problems.map((problem) => label(problem)),
      };
    },
    problem: async (id, signal) => {
      const problem = await session.problem(id, signal);
      originals.set(id, problem);
      return label(problem);
    },
    statement: async (id, signal) =>
      withoutInlineExamples(
        withoutDuplicate(await session.statement(id, signal), originals.get(id)),
      ),
  };
  // Standings and clarifications can become available only after the first full status read.
  return Object.defineProperties(displayed, {
    clars: { enumerable: true, get: () => session.clars },
    standings: {
      enumerable: true,
      get: () => {
        const standings = session.standings;
        if (standings === undefined) {
          return;
        }
        return {
          load: async (signal?: AbortSignal) => {
            const table = await standings.load(signal);
            return { ...table, problems: table.problems.map((problem) => label(problem)) };
          },
        };
      },
    },
  });
}
