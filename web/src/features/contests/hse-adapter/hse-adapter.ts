import type {
  AdapterContext,
  CatalogContext,
  ContestCatalogFeature,
  ContestSession,
  ContestSummary,
  InstanceRef,
  ProblemId,
  ProblemSummary,
  SiteAdapter,
} from "@iamnalinor/better-judge/contract";

import { awaitWithSignal } from "#web/api/chat/abort.ts";

import { assignmentNumber, displaySession } from "./display.ts";
import { groupCandidatesFromLogin } from "./group-from-login.ts";
import {
  type AdapterLogger,
  HsePageHttpError,
  loadSessionGroup,
  readPage,
} from "./load-session-group.ts";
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

function variantIds(
  numbers: readonly string[],
  problems: readonly ProblemSummary[],
): null | readonly ProblemId[] {
  // The group page lists "7"; the judge can name that task "02-7" in this contest.
  const taskNumbers = problems.map(({ id, shortName }) => ({
    id,
    number: assignmentNumber(shortName),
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

async function availableProblems(
  session: ContestSession,
  logger: AdapterLogger,
  signal?: AbortSignal,
): Promise<readonly ProblemSummary[]> {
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

function decorateHomework({
  session,
  loadGroup,
  logger,
}: {
  readonly session: ContestSession;
  readonly loadGroup: SessionGroup;
  readonly logger: AdapterLogger;
}) {
  const homework = async (signal?: AbortSignal) => {
    const group = await loadGroup(signal);
    const entry = group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId);
    if (entry === undefined && group !== null) {
      logger.warn("Unable to read the HSE homework for this contest.");
    }
    return entry;
  };

  return {
    variant: {
      load: async (signal, knownProblems) => {
        const [entry, problems] = await Promise.all([
          homework(signal),
          knownProblems ?? availableProblems(session, logger, signal),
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
  } satisfies Pick<ContestSession, "deadlines" | "variant">;
}

export function createHseAdapter({ logger = defaultLogger, testOrigin }: AdapterOptions = {}) {
  // Share public course names across contest sessions, including deep links after F5.
  const streams = new Map<string, Promise<readonly ContestSummary[]>>();
  const titles = async (context: CatalogContext, signal?: AbortSignal) => {
    const key = context.instance.origin;
    let pending = streams.get(key);
    if (pending === undefined) {
      pending = streamCatalog(context, logger).load();
      streams.set(key, pending);
    }
    try {
      return await (signal === undefined ? pending : awaitWithSignal(pending, signal));
    } catch {
      signal?.throwIfAborted();
      if (streams.get(key) === pending) {
        streams.delete(key);
      }
      return [];
    }
  };
  const groups = new Map<string, SessionGroup>();
  return {
    id: "hse",
    matches: ({ origin }: InstanceRef) => origin === hseOrigin || origin === testOrigin,
    catalog: (context: CatalogContext) => ({
      load: async (signal?: AbortSignal) => {
        const contests = await streamCatalog(context, logger).load(signal);
        streams.set(context.instance.origin, Promise.resolve(contests));
        return contests;
      },
    }),
    decorate: (session: ContestSession, context: AdapterContext): ContestSession => {
      const displayed = displaySession(session, (signal) => titles(context, signal));
      const candidates = groupCandidatesFromLogin(context.user.login);
      if (candidates === null) {
        return displayed;
      }
      const key = JSON.stringify([
        context.instance.origin,
        context.user.id,
        context.user.login,
        context.user.displayName,
      ]);
      const loadGroup = groups.get(key) ?? loadSessionGroup({ context, candidates, logger });
      groups.set(key, loadGroup);
      return Object.assign(displayed, decorateHomework({ session, loadGroup, logger }));
    },
  } satisfies SiteAdapter;
}
