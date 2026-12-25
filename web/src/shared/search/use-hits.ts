import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo } from "react";

import { labelIndexQuery, searchIndexQuery } from "#web/api/queries.ts";
import { prepareIndex, search, type SearchHit } from "#web/domain/search.ts";

import { LOADING, NOT_FOUND } from "./search-parts.tsx";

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
  if (index.isError || labels.isError) {
    return { hits: [], status: "Не удалось загрузить поиск. Проверь подключение.", stale: false };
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
