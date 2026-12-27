import type { JSX } from "react";

import { isNetworkFailure } from "#web/domain/failure.ts";
import { reloadSite } from "#web/shared/offline/site-reload.ts";
import { RotateCwIcon } from "#web/shared/ui/icons.tsx";

import type { ChatLoadFailure } from "./load-failure.ts";

import { TriangleExclamationPointIcon } from "../icons.tsx";

const HINTS = {
  network: "Проверь подключение и попробуй еще раз",
  offline: "Нет сети. Чат откроется, когда связь вернется",
  // The answer of the server is the explanation: see `detail`.
  server: null,
  stale: "Похоже, вышла новая версия сайта",
} as const satisfies Record<ChatLoadFailure, null | string>;

/** With these the reader knows the cause and what to do: the wording of the browser adds nothing. */
const EXPLAINED: ReadonlySet<ChatLoadFailure> = new Set(["offline", "stale"]);

type Props = {
  /** The technical reason. */
  readonly detail: string;
  readonly failure: ChatLoadFailure;
  readonly onRetry: () => void;
};

/**
The one «could not load» message of the chat: shown in the shell when the chat code did not
arrive and in the log when a thread did not. It sits in the middle of the area it stands for.
*/
export const ChatLoadError = ({ detail, failure, onRetry }: Props): JSX.Element => (
  <div className="ai-load-error ai-fade" role="alert">
    <span aria-hidden="true" className="ai-load-error-icon">
      <TriangleExclamationPointIcon />
    </span>
    <b>Не удалось загрузить чат</b>
    {HINTS[failure] !== null && <p>{HINTS[failure]}</p>}
    {!EXPLAINED.has(failure) && <p>{detail}</p>}
    <button
      className="ai-btn ai-btn-2"
      onClick={
        failure === "stale"
          ? () => {
              reloadSite(() => {
                location.reload();
              });
            }
          : onRetry
      }
      type="button"
    >
      {failure === "stale" ? (
        "Обновить страницу"
      ) : (
        <>
          <RotateCwIcon />
          Повторить
        </>
      )}
    </button>
  </div>
);

/** Why a thread did not load; a new site version only breaks the chat code. */
export const threadLoadFailure = (error: Error): ChatLoadFailure => {
  if (!isNetworkFailure(error)) {
    return "server";
  }
  return navigator.onLine ? "network" : "offline";
};
