import type { ContestSummary, InstanceRef } from "@iamnalinor/better-judge/contract";
import type { QueryClient } from "@tanstack/react-query";

import { contestQueryKeys } from "@iamnalinor/better-judge/ui";

type CachedCatalog = {
  readonly available: true;
  readonly contests: readonly ContestSummary[];
};

const CATALOG_CACHE_TTL_MS = 3_600_000;

const cacheKey = (origin: string): string => `hse:bj:catalog:${origin}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const decodeSummary = (value: unknown, instance: InstanceRef): ContestSummary | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const { contestId, title } = value;
  return typeof contestId === "string" && typeof title === "string"
    ? { ref: { instance, contestId }, title }
    : undefined;
};

const readCatalogSnapshot = (instance: InstanceRef): CachedCatalog | undefined => {
  try {
    const raw = globalThis.localStorage.getItem(cacheKey(instance.origin));
    if (raw === null) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      typeof parsed["savedAt"] !== "number" ||
      Date.now() - parsed["savedAt"] >= CATALOG_CACHE_TTL_MS ||
      !Array.isArray(parsed["contests"])
    ) {
      return undefined;
    }
    const contests = parsed["contests"]
      .map((item) => decodeSummary(item, instance))
      .filter((item): item is ContestSummary => item !== undefined);
    return contests.length > 0 ? { available: true, contests } : undefined;
  } catch {
    return undefined;
  }
};

const writeCatalogSnapshot = (origin: string, contests: readonly ContestSummary[]): void => {
  try {
    const entries = contests.map(({ ref, title }) => ({
      contestId: ref.contestId,
      title,
    }));
    globalThis.localStorage.setItem(
      cacheKey(origin),
      JSON.stringify({ savedAt: Date.now(), contests: entries }),
    );
  } catch {
    // Ignore quota or private-mode errors; live catalog still works.
  }
};

const isCatalogData = (value: unknown): value is CachedCatalog =>
  isRecord(value) && value["available"] === true && Array.isArray(value["contests"]);

const isCatalogKey = (key: unknown, base: readonly unknown[]): boolean =>
  Array.isArray(key) &&
  key.length >= base.length &&
  base.every((part, index) => key[index] === part);

/** Hydrates stale catalog data from localStorage for instant render and persists fresh loads. */
export const bindCatalogCache = (queryClient: QueryClient, instance: InstanceRef): (() => void) => {
  const baseKey: readonly unknown[] = contestQueryKeys.catalog(instance);
  const cached = readCatalogSnapshot(instance);
  if (cached !== undefined) {
    queryClient.setQueryData(baseKey, cached, { updatedAt: 0 });
  }
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") {
      return;
    }
    if (isCatalogKey(event.query.queryKey, baseKey) && isCatalogData(event.query.state.data)) {
      writeCatalogSnapshot(instance.origin, event.query.state.data.contests);
    }
  });
};
