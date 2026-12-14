import type {
  AdapterContext,
  CatalogContext,
  ContestCatalogFeature,
  ContestRef,
  ContestSession,
  ContestSummary,
  InstanceRef,
  ProblemId,
  ProblemSummary,
  SiteAdapter,
  UserIdentity,
} from "@iamnalinor/better-judge/contract";

import { awaitWithSignal } from "#web/api/chat/abort.ts";

import { assignmentNumber, displaySession } from "./display.ts";
import { groupCandidatesFromLogin } from "./group-from-login.ts";
import {
  type AdapterLogger,
  hsePageErrorKind,
  hsePageFailure,
  loadSessionGroup,
  readPage,
} from "./load-session-group.ts";
import { type HseContest, parseStreamPage } from "./parse-stream-page.ts";
import { groupStandings } from "./standings.ts";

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
const PENALTY_WINDOW_MS = 7 * 24 * 3600 * 1000;
const PENALTY_FIRST = "0.75x";
const PENALTY_SECOND = "0.5x";

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const formatHeaderDate = (ms: number): string => {
  const date = new Date(ms);
  const day = date.getDate();
  const month = MONTHS[date.getMonth()] ?? "";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${String(day)} ${month}, ${hours}:${minutes}`;
};

const ONE_DAY_MS = 24 * 3600 * 1000;

const pad2 = (value: number): string => String(value).padStart(2, "0");

const formatHms = (remainingMs: number): string => {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${Math.floor(total / 3600)}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
};

/** Header label for HSE penalty windows; returns undefined before the deadline so BJ formats it normally. */
export const hseDeadlineHeaderLabel = (at: number, now = Date.now()): string | undefined => {
  if (now < at) {
    return undefined;
  }
  const lateLimit = at + PENALTY_WINDOW_MS;
  if (now >= lateLimit) {
    return `Загрузка со штрафом ${PENALTY_SECOND}`;
  }
  // The last day counts down like BJ's own "Осталось …", with the penalty tier spelled out.
  return lateLimit - now < ONE_DAY_MS
    ? `Осталось ${formatHms(lateLimit - now)} для загрузки со штрафом ${PENALTY_FIRST}`
    : `До ${formatHeaderDate(lateLimit)} со штрафом ${PENALTY_FIRST}`;
};

/** Milliseconds until the next HSE penalty boundary, or undefined once the 0.5x tier is reached. */
export const nextHseDeadlineTransitionMs = (at: number, now = Date.now()): number | undefined => {
  if (now < at) {
    return at - now;
  }
  const lateLimit = at + PENALTY_WINDOW_MS;
  return now < lateLimit ? lateLimit - now : undefined;
};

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
        const kind = hsePageErrorKind(error);
        throw hsePageFailure(
          { kind, retryable: false },
          {
            cause: "HSE catalog request failed",
            operation: "hse-catalog",
            url: new URL("/hse/", context.instance.origin).href,
          },
          error,
        );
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

async function statusProblems(
  session: ContestSession,
  signal?: AbortSignal,
): Promise<readonly ProblemSummary[]> {
  const { problems } = await session.status({ signal });
  return problems;
}

async function availableProblems(
  session: ContestSession,
  logger: AdapterLogger,
  signal?: AbortSignal,
): Promise<readonly ProblemSummary[]> {
  try {
    return await statusProblems(session, signal);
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
  readonly loadGroup: () => SessionGroup | undefined;
  readonly logger: AdapterLogger;
}) {
  const homework = async (signal?: AbortSignal) => {
    const group = (await loadGroup()?.load(signal)) ?? null;
    const entry = group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId);
    if (entry === undefined && group !== null) {
      logger.warn("Unable to read the HSE homework for this contest.");
    }
    return entry;
  };

  const publishedRows = async (signal?: AbortSignal) => {
    const group = (await loadGroup()?.loadPublished(signal)) ?? null;
    return (
      group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId)
        ?.publishedRows ?? []
    );
  };

  return {
    standings: {
      isAvailable: async (signal) => {
        const rows = await publishedRows(signal);
        return rows.length > 0;
      },
      load: async (signal, knownProblems) => {
        const rows = await publishedRows(signal);
        const problems =
          knownProblems ?? (rows.length === 0 ? [] : await statusProblems(session, signal));
        return groupStandings(rows, problems);
      },
    },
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
        // One contest-wide deadline from eJudge, falling back to the public schedule. Submissions stay open.
        const at = native[0]?.at ?? entry?.deadlineAt ?? null;
        return at === null
          ? []
          : [
              {
                at,
                title: "Дедлайн",
                formatHeaderLabel: (nowMs: number) => hseDeadlineHeaderLabel(at, nowMs),
              },
            ];
      },
    },
  } satisfies Pick<ContestSession, "deadlines" | "standings" | "variant">;
}

const groupKey = (origin: string, user: UserIdentity) =>
  JSON.stringify([origin, user.id, user.login, user.displayName]);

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
  const adapter = {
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
      const candidates = groupCandidatesFromLogin(context.user.login);
      if (candidates === null) {
        return displaySession(session);
      }
      const loadGroup = () => {
        const user = context.user;
        if (user.displayName.trim() === "" || user.displayName === user.login) {
          return;
        }
        const key = groupKey(context.instance.origin, user);
        const existing = groups.get(key);
        if (existing !== undefined) {
          return existing;
        }
        const group = loadSessionGroup({ context: { ...context, user }, candidates, logger });
        groups.set(key, group);
        return group;
      };
      return displaySession(session, decorateHomework({ session, loadGroup, logger }));
    },
  } satisfies SiteAdapter;
  return Object.assign(adapter, {
    loadTitle: async (
      { instance, contestId }: ContestRef,
      transport: CatalogContext["transport"],
      signal?: AbortSignal,
    ) => {
      if (!adapter.matches(instance)) {
        return null;
      }
      const published = await titles({ instance, transport }, signal);
      return published.find(({ ref }) => ref.contestId === contestId)?.title ?? null;
    },
    isGroupExpired: (instance: InstanceRef, user: UserIdentity) =>
      groups.get(groupKey(instance.origin, user))?.isExpired() ?? false,
  });
}
