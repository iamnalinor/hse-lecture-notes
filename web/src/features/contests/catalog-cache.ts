import type { ContestSummary, InstanceRef } from "@iamnalinor/better-judge/contract";
import type { QueryClient } from "@tanstack/react-query";

import { contestQueryKeys } from "@iamnalinor/better-judge/ui";

type CachedCatalog = {
  readonly available: true;
  readonly contests: readonly ContestSummary[];
};

const CATALOG_CACHE_TTL_MS = 3_600_000;

const cacheKey = (instance: InstanceRef, userId: string): string =>
  `hse:bj:catalog:${instance.origin}:${instance.entryPath}:${userId}`;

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

const readCatalogSnapshot = (instance: InstanceRef, userId: string): CachedCatalog | undefined => {
  try {
    const raw = globalThis.localStorage.getItem(cacheKey(instance, userId));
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

const writeCatalogSnapshot = (
  instance: InstanceRef,
  userId: string,
  contests: readonly ContestSummary[],
): void => {
  if (contests.length === 0) {
    return;
  }
  try {
    const entries = contests.map(({ ref, title }) => ({
      contestId: ref.contestId,
      title,
    }));
    globalThis.localStorage.setItem(
      cacheKey(instance, userId),
      JSON.stringify({ savedAt: Date.now(), contests: entries }),
    );
  } catch {
    // Ignore quota or private-mode errors; live catalog still works.
  }
};

const isCatalogData = (value: unknown): value is CachedCatalog =>
  isRecord(value) && value["available"] === true && Array.isArray(value["contests"]);

const catalogUserIdOfKey = (key: unknown, base: readonly unknown[]): string | undefined => {
  if (
    !Array.isArray(key) ||
    key.length !== base.length + 1 ||
    base.some((part, index) => key[index] !== part)
  ) {
    return undefined;
  }
  const userId: unknown = key[base.length];
  return typeof userId === "string" && userId.length > 0 ? userId : undefined;
};

/** Hydrates stale catalog data from localStorage for instant render and persists fresh loads. */
export const bindCatalogCache = (
  queryClient: QueryClient,
  instance: InstanceRef,
  initialUserId?: string,
): { readonly hydrateUser: (userId: string) => void; readonly dispose: () => void } => {
  const baseKey: readonly unknown[] = contestQueryKeys.catalog(instance);
  const hydrateUser = (userId: string): void => {
    const key = [...baseKey, userId] as const;
    if (queryClient.getQueryData(key) !== undefined) {
      return;
    }
    const cached = readCatalogSnapshot(instance, userId);
    if (cached !== undefined) {
      queryClient.setQueryData(key, cached, { updatedAt: 0 });
    }
  };
  if (initialUserId !== undefined) {
    hydrateUser(initialUserId);
  }
  const dispose = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") {
      return;
    }
    const userId = catalogUserIdOfKey(event.query.queryKey, baseKey);
    if (userId !== undefined && isCatalogData(event.query.state.data)) {
      writeCatalogSnapshot(instance, userId, event.query.state.data.contests);
    }
  });
  return { hydrateUser, dispose };
};
