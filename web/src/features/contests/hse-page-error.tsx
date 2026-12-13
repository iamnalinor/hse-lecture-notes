import { isProviderError } from "@iamnalinor/better-judge/contract";
import { Button, ErrorPanel, LAYOUT_PAGE, useContestApp } from "@iamnalinor/better-judge/ui";
import { notifyManager, type QueryKey } from "@tanstack/react-query";
import { type ReactNode, useCallback, useSyncExternalStore } from "react";

import { hsePageDiagnostic } from "./hse-adapter/page-diagnostic.ts";

const errorCopy = {
  offline: {
    title: "Нет связи с сервером",
    description: "Не удалось установить соединение. Проверь подключение и попробуй снова.",
  },
  timeout: {
    title: "Сервер не ответил вовремя",
    description: "Превышено время ожидания ответа от сервера.",
  },
  rateLimited: {
    title: "Слишком много запросов",
    description: "Сервер временно ограничил частоту обращений. Подожди немного и повтори.",
  },
  protocol: {
    title: "Неожиданный ответ сервера",
  },
};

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
  const kind = isProviderError(error) ? error.kind : undefined;
  const copy =
    kind === "offline" || kind === "timeout" || kind === "rateLimited"
      ? errorCopy[kind]
      : errorCopy.protocol;
  return summary === undefined ? (
    children
  ) : (
    <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
      <ErrorPanel
        {...copy}
        actions={
          <Button
            onClick={() => {
              const query = failedQuery();
              if (query !== undefined) {
                void queryClient.refetchQueries({ queryKey: query.queryKey, exact: true });
              }
            }}
            variant="primary"
          >
            Повторить
          </Button>
        }
        summary={summary}
      />
    </main>
  );
};
