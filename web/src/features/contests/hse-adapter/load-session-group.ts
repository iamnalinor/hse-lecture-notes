import type { AdapterContext, CatalogContext, Logger } from "@iamnalinor/better-judge/contract";

import { awaitWithSignal } from "#web/api/chat/abort.ts";

import { type GroupPage, parseGroupPage } from "./parse-group-page.ts";

type Page = { readonly document: Document; readonly url: URL };

export async function readPage(
  { instance, transport }: CatalogContext,
  path: string,
  signal?: AbortSignal,
): Promise<null | Page> {
  signal?.throwIfAborted();
  const url = new URL(path, instance.origin);
  const response = await transport.send({ method: "GET", url: url.href, timeoutMs: 8000 }, signal);
  signal?.throwIfAborted();
  if (response.status < 200 || response.status >= 300) {
    return null;
  }
  const html = await response.text();
  signal?.throwIfAborted();
  return { document: new DOMParser().parseFromString(html, "text/html"), url };
}

async function resolveGroup(
  { context, candidates, logger }: GroupLookup,
  signal: AbortSignal,
): Promise<GroupPage | null> {
  try {
    const pages = await Promise.all(
      candidates.map(async (group) => {
        const page = await readPage(context, `/hse/${group}/`, signal);
        return page === null ? null : parseGroupPage(page.document, page.url, context.user);
      }),
    );
    // An unreadable candidate leaves the collision unresolved.
    if (pages.every((page) => page !== null && page.membership !== "ambiguous")) {
      const confirmed = pages.filter((page) => page?.membership === "unique");
      if (confirmed.length === 1) {
        return confirmed[0] ?? null;
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  logger.warn("Unable to resolve the HSE group.");
  return null;
}

type GroupLookup = {
  readonly context: AdapterContext;
  readonly candidates: readonly string[];
  readonly logger: Pick<Logger, "warn">;
};

export function loadSessionGroup(
  lookup: GroupLookup,
): (signal?: AbortSignal) => Promise<GroupPage | null> {
  type PendingGroup = {
    readonly controller: AbortController;
    readonly result: Promise<GroupPage | null>;
    readers: number;
  };
  let settled: GroupPage | null | undefined;
  let pending: PendingGroup | undefined;

  const settle = async (signal: AbortSignal) => {
    const group = await resolveGroup(lookup, signal);
    signal.throwIfAborted();
    settled = group;
    return group;
  };

  return async (signal?: AbortSignal): Promise<GroupPage | null> => {
    signal?.throwIfAborted();
    if (settled !== undefined) {
      return settled;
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
}
