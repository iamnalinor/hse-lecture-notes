import { isProviderError } from "@iamnalinor/better-judge/contract";
import {
  describePageError,
  ERROR_PAGE_LAYOUT,
  ErrorPanel,
  RetryButton,
  useContestApp,
} from "@iamnalinor/better-judge/ui";
import { notifyManager, type QueryKey } from "@tanstack/react-query";
import { type ReactNode, useCallback, useSyncExternalStore } from "react";

import { hsePageDiagnostic } from "./hse-adapter/page-diagnostic.ts";

const noError = () => null;

/** Better Judge owns fetching; the host renders only the additional local diagnostic. */
export const HsePageError = ({
  children,
  keys,
}: {
  readonly children: ReactNode;
  readonly keys: readonly QueryKey[];
}) => {
  const { queryClient } = useContestApp();
  const subscribe = useCallback(
    (listener: () => void) =>
      queryClient.getQueryCache().subscribe(notifyManager.batchCalls(listener)),
    [queryClient],
  );
  const queryCache = queryClient.getQueryCache();
  const failedQuery = () =>
    keys
      .map((queryKey) => queryCache.find({ queryKey, exact: true }))
      .find((query) => query?.state.status === "error");
  const error = useSyncExternalStore(subscribe, () => failedQuery()?.state.error ?? null, noError);
  const summary = hsePageDiagnostic(error);
  const copy = describePageError(error);
  const retryAt = isProviderError(error) ? error.retryAt : undefined;
  return summary === undefined ? (
    children
  ) : (
    <main className={ERROR_PAGE_LAYOUT}>
      <ErrorPanel
        {...copy}
        actions={
          <RetryButton
            {...(retryAt !== undefined && { retryAt })}
            onClick={() => {
              const query = failedQuery();
              if (query !== undefined) {
                void queryClient.refetchQueries({ queryKey: query.queryKey, exact: true });
              }
            }}
            variant="primary"
          />
        }
        summary={summary}
      />
    </main>
  );
};
