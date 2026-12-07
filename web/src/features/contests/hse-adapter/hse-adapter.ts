import type {
  AdapterContext,
  AdapterLogger,
  AdapterSession,
  CatalogContext,
  ContestCatalogFeature,
  ContestSummary,
  DecoratedSession,
  InstanceRef,
  ProblemSummary,
} from "./adapter-contract.ts";

import { groupCandidatesFromLogin } from "./group-from-login.ts";
import { HsePageHttpError, loadSessionGroup, readPage } from "./load-session-group.ts";
import { type HseContest, parseStreamPage } from "./parse-stream-page.ts";

type AdapterOptions = {
  readonly logger?: AdapterLogger;
  readonly testOrigin?: string;
};

const defaultLogger: AdapterLogger = {
  warn: (message) => {
    // eslint-disable-next-line no-console -- Report a static fallback message when the host supplies no logger.
    console.warn(message);
  },
};

const hseOrigin = "https://contest.solutions";

function summaries(
  contests: readonly HseContest[],
  instance: CatalogContext["instance"],
): readonly ContestSummary[] {
  return contests.map(({ contestId, title }) => ({ ref: { instance, contestId }, title }));
}

function streamCatalog(context: CatalogContext, logger: AdapterLogger): ContestCatalogFeature {
  return {
    load: async (signal) => {
      try {
        const page = await readPage(context, "/hse/", signal);
        return summaries(parseStreamPage(page.document, page.url), context.instance);
      } catch (error) {
        signal?.throwIfAborted();
        const message = "Unable to load the HSE stream catalog.";
        logger.warn(message);
        throw error instanceof HsePageHttpError ? error : new Error(message);
      }
    },
  };
}

function variantIds<Id extends string>(
  numbers: readonly string[],
  problems: readonly ProblemSummary<Id>[],
): null | readonly Id[] {
  // The group page lists "7"; the judge can name that task "02-7" in this contest.
  const taskNumbers = problems.map(({ id, shortName }) => ({
    id,
    number: /^\d+-([1-9]\d*)$/u.exec(shortName)?.[1] ?? shortName,
  }));
  const matches = numbers.map((number) =>
    taskNumbers.filter((problem) => problem.number === number),
  );
  if (matches.some((entries) => entries.length !== 1)) {
    return null;
  }
  const ids = matches.flatMap((entries) => entries.map(({ id }) => id));
  return new Set(ids).size === numbers.length ? ids : null;
}

async function availableProblems<Id extends string>(
  session: AdapterSession<Id>,
  logger: AdapterLogger,
  signal?: AbortSignal,
): Promise<readonly ProblemSummary<Id>[]> {
  try {
    const status = await session.status(signal);
    return status.problems;
  } catch {
    signal?.throwIfAborted();
    logger.warn("Unable to verify HSE problems against eJudge.");
    return [];
  }
}

type SessionGroup = ReturnType<typeof loadSessionGroup>;

function decorateHomework<Id extends string, Session extends AdapterSession<Id>>({
  session,
  loadGroup,
  logger,
}: {
  readonly session: AdapterSession<Id> & Session;
  readonly loadGroup: SessionGroup;
  readonly logger: AdapterLogger;
}): DecoratedSession<Id, Session> {
  const homework = async (signal?: AbortSignal) => {
    const group = await loadGroup(signal);
    const entry = group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId);
    if (entry === undefined && group !== null) {
      logger.warn("Unable to read the HSE homework for this contest.");
    }
    return entry;
  };

  return {
    ...session,
    variant: {
      load: async (signal) => {
        const [entry, problems] = await Promise.all([
          homework(signal),
          availableProblems(session, logger, signal),
        ]);
        const numbers = entry?.problemNumbers ?? null;
        if (numbers !== null && problems.length > 0) {
          const ids = variantIds(numbers, problems);
          if (ids !== null) {
            return ids;
          }
          logger.warn("Unable to match the HSE variant to eJudge problems.");
        }
        return problems.map(({ id }) => id);
      },
    },
    deadlines: {
      load: async (signal) => {
        const [entry, native] = await Promise.all([
          homework(signal),
          session.deadlines?.load(signal) ?? [],
        ]);
        // A public schedule does not show whether eJudge allows submissions after the deadline.
        const at = entry?.deadlineAt ?? null;
        return at === null || native.some((note) => note.at === at && note.problemId === undefined)
          ? native
          : [...native, { at, title: "Дедлайн" }];
      },
    },
  };
}

// The enumerable symbol survives the session copies made by composing decorators.
const groupCatalogKey = Symbol("HSE group catalog");

export function createHseAdapter({ logger = defaultLogger, testOrigin }: AdapterOptions = {}) {
  type SessionGroupCatalog = { readonly [groupCatalogKey]?: ContestCatalogFeature };
  return {
    id: "hse",
    matches: ({ origin }: InstanceRef) => origin === hseOrigin || origin === testOrigin,
    catalog: (context: CatalogContext) => streamCatalog(context, logger),
    decorate: <Id extends string, Session extends AdapterSession<Id>>(
      session: AdapterSession<Id> & Session,
      context: AdapterContext,
    ): DecoratedSession<Id, Session> & SessionGroupCatalog => {
      const fallback = streamCatalog(context, logger);
      const candidates = groupCandidatesFromLogin(context.user.login);
      if (candidates === null) {
        return { ...session, [groupCatalogKey]: fallback };
      }

      const loadGroup = loadSessionGroup({ context, candidates, logger });
      const decorated = decorateHomework({ session, loadGroup, logger });
      return {
        ...decorated,
        [groupCatalogKey]: {
          load: async (signal) => {
            const group = await loadGroup(signal);
            return group === null
              ? await fallback.load(signal)
              : summaries(group.homeworks, context.instance);
          },
        },
      };
    },
    groupCatalog: (session: AdapterSession<string> & SessionGroupCatalog) =>
      session[groupCatalogKey],
  };
}
