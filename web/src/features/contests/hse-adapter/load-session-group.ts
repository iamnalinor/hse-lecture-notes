import {
  type AdapterContext,
  type CatalogContext,
  isProviderError,
  type Logger,
  providerError,
} from "@iamnalinor/better-judge/contract";

import { awaitWithSignal } from "#web/api/chat/abort.ts";

import { retryAfterAt } from "../retry-after.ts";
import { hseTransportError } from "./page-diagnostic.ts";
import { type GroupPage, parseGroupPage } from "./parse-group-page.ts";

export type AdapterLogger = Pick<Logger, "warn">;

type Page = { readonly document: Document; readonly url: URL };

export class HsePageHttpError extends Error {
  readonly status: number;
  readonly url: string;
  readonly retryAt: number | undefined;

  constructor(status: number, url: string, retryAt?: number) {
    super(`HSE page request failed with HTTP ${status}.`);
    this.status = status;
    this.url = url;
    this.retryAt = retryAt;
  }
}

export const hsePageErrorKind = (error: unknown) => {
  if (error instanceof HsePageHttpError) {
    if (error.status === 403) {
      return "forbidden";
    }
    if (error.status === 429) {
      return "rateLimited";
    }
  }
  return isProviderError(error) ? error.kind : "protocol";
};

export async function readPage(
  { instance, transport }: CatalogContext,
  path: string,
  signal?: AbortSignal,
): Promise<Page> {
  signal?.throwIfAborted();
  const url = new URL(path, instance.origin);
  const response = await transport.send(
    { method: "GET", url: url.href, timeoutMs: 8000, isReadOnly: true },
    signal,
  );
  signal?.throwIfAborted();
  if (response.status < 200 || response.status >= 300) {
    throw new HsePageHttpError(response.status, url.href, retryAfterAt(response));
  }
  const html = await response.text();
  signal?.throwIfAborted();
  return { document: new DOMParser().parseFromString(html, "text/html"), url };
}

const GROUP_PAGE_TTL_MS = 60 * 60 * 1000;

type GroupResult = GroupPage | null | undefined | { readonly error: unknown };

export const hsePageFailure = (
  failure: Parameters<typeof providerError>[0],
  meta: { readonly cause: string; readonly operation: string; readonly url: string },
  error: unknown,
) => {
  if (!(error instanceof HsePageHttpError)) {
    return hseTransportError(failure, meta, error);
  }
  const wrapped = providerError(failure, meta.cause, {
    httpStatus: error.status,
    requestDiagnostic: { resource: error.url, operation: meta.operation, status: error.status },
  });
  return error.retryAt === undefined ? wrapped : Object.assign(wrapped, { retryAt: error.retryAt });
};

const readGroupPage = async (context: AdapterContext, path: string, signal: AbortSignal) => {
  try {
    return await readPage(context, path, signal);
  } catch (error) {
    signal.throwIfAborted();
    const kind = hsePageErrorKind(error);
    const failure = {
      kind: kind === "submitOutcomeUnknown" ? ("protocol" as const) : kind,
      retryable: isProviderError(error) && error.retryable,
    };
    throw hsePageFailure(
      failure,
      {
        cause: "HSE group page request failed",
        operation: "hse-group",
        url: new URL(path, context.instance.origin).href,
      },
      error,
    );
  }
};

async function resolveGroup(
  { context, candidates, logger }: GroupLookup,
  signal: AbortSignal,
): Promise<GroupResult> {
  let pages: readonly (GroupPage | null)[];
  try {
    pages = await Promise.all(
      candidates.map(async (group) => {
        const page = await readGroupPage(context, `/hse/${group}/`, signal);
        return parseGroupPage(page.document, page.url, {
          user: context.user,
          canShowPartial: candidates.length === 1,
        });
      }),
    );
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Unable to resolve the HSE group.");
    return { error };
  }

  if (pages.includes(null)) {
    // An unreadable candidate leaves membership unresolved. Try again on the next load.
    logger.warn("Unable to resolve the HSE group.");
    return undefined;
  }

  const confirmed = pages.filter((page) => page?.membership === "unique");
  if (confirmed.length === 1 && pages.every((page) => page?.membership !== "ambiguous")) {
    return confirmed[0] ?? null;
  }

  logger.warn("Unable to resolve the HSE group.");
  return null;
}

type GroupLookup = {
  readonly context: AdapterContext;
  readonly candidates: readonly string[];
  readonly logger: AdapterLogger;
};

export function loadSessionGroup(lookup: GroupLookup) {
  type PendingGroup = {
    readonly controller: AbortController;
    readonly result: Promise<GroupResult>;
    readers: number;
  };
  let settled: undefined | { readonly group: GroupPage | null; readonly expiresAt: number };
  let pending: PendingGroup | undefined;

  const settle = async (signal: AbortSignal) => {
    const group = await resolveGroup(lookup, signal);
    signal.throwIfAborted();
    // Show completed homework now and allow a later load to pick up newly completed tabs.
    if (group === null || (group !== undefined && !("error" in group) && group.partial !== true)) {
      settled = { group, expiresAt: Date.now() + GROUP_PAGE_TTL_MS };
    }
    return group;
  };

  const read = async (signal?: AbortSignal): Promise<GroupResult> => {
    signal?.throwIfAborted();
    if (settled !== undefined && Date.now() < settled.expiresAt) {
      return settled.group;
    }

    if (pending === undefined) {
      const controller = new AbortController();
      pending = { controller, result: settle(controller.signal), readers: 0 };
    }

    const request = pending;
    request.readers += 1;
    try {
      return await (signal === undefined
        ? request.result
        : awaitWithSignal(request.result, signal));
    } finally {
      request.readers -= 1;
      // Concurrent feature queries share the load and can cancel independently.
      if (request.readers === 0) {
        pending = undefined;
        request.controller.abort();
      }
    }
  };
  return {
    isExpired: () => settled !== undefined && Date.now() >= settled.expiresAt,
    load: async (signal?: AbortSignal): Promise<GroupPage | null> => {
      const result = await read(signal);
      return result !== undefined && result !== null && "error" in result ? null : (result ?? null);
    },
    loadPublished: async (signal?: AbortSignal): Promise<GroupPage | null> => {
      const result = await read(signal);
      if (result !== undefined && result !== null && "error" in result) {
        throw result.error;
      }
      return result ?? null;
    },
  };
}
