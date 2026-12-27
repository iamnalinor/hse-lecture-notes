import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo } from "react";

import { labelIndexQuery, searchIndexQuery } from "#web/api/queries.ts";
import { asError, failureDetail, isNetworkFailure } from "#web/domain/failure.ts";
import { prepareIndex, search, type SearchHit } from "#web/domain/search.ts";

import { LOADING, NOT_FOUND } from "./search-parts.tsx";

const failureStatus = (error: Error): string => {
  const hint = isNetworkFailure(error) ? ". Проверь подключение" : "";
  return `Не удалось загрузить поиск${hint} (${failureDetail(error)})`;
};

/** The index (a few megabytes) is fetched once wanted: the field is touched, or the connection is free (`usePrefetchWhenFree`). */
export const useHits = (
  query: string,
  isWanted: boolean,
): { readonly hits: readonly SearchHit[]; readonly status: string; readonly stale: boolean } => {
  const deferredQuery = useDeferredValue(query);
  // The header is above every error boundary: a failed load must not take the whole page down.
  const own = { enabled: isWanted, throwOnError: false };
  // A stable `select`: the index is prepared once, not on every render.
  const index = useQuery({ ...searchIndexQuery, ...own, select: prepareIndex });
  const labels = useQuery({ ...labelIndexQuery, ...own });
  const hits = useMemo(
    () =>
      index.data === undefined || labels.data === undefined
        ? []
        : search(index.data, labels.data, deferredQuery),
    [index.data, labels.data, deferredQuery],
  );
  const error = index.error ?? labels.error;
  if (error !== null) {
    return { hits: [], status: failureStatus(asError(error)), stale: false };
  }
  const isLoading =
    deferredQuery.trim() === "" || index.data === undefined || labels.data === undefined;
  const readyStatus = hits.length === 0 ? NOT_FOUND : "";
  return {
    hits,
    stale: deferredQuery !== query,
    status: isLoading ? LOADING : readyStatus,
  };
};
