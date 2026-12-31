import type { JSX } from "react";

import type { CodeLoginStatus } from "../session/use-code-login.ts";

import { CheckIcon } from "../icons.tsx";

const pluralMinutes = (minutes: number): string => {
  const mod100 = minutes % 100;
  const mod10 = minutes % 10;
  if (mod10 === 1 && mod100 !== 11) {
    return "минуту";
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "минуты";
  }
  return "минут";
};

export const StatusMessage = ({
  onRetry,
  status,
}: {
  readonly onRetry: () => void;
  readonly status: CodeLoginStatus;
}): JSX.Element => {
  if (status.kind === "checking") {
    return (
      <span className="ai-code-checking">
        <span aria-hidden="true" className="ai-spin" />
        Проверяем код…
      </span>
    );
  }
  if (status.kind === "ok") {
    return (
      <span className="ai-code-ok">
        <CheckIcon />
        Готово, входим
      </span>
    );
  }
  if (status.kind === "invalid") {
    return <>Код не подошел или устарел. Отправь боту /start, придет новый</>;
  }
  if (status.kind === "rate_limited") {
    return (
      <>
        {`Слишком много попыток. Попробуй через ${String(status.minutes)} ${pluralMinutes(status.minutes)}`}
      </>
    );
  }
  if (status.kind === "network") {
    return (
      <>
        {`Не удалось проверить код: ${status.detail.replace(/\.$/u, "")}. `}
        <button
          aria-label="Повторить проверку кода"
          className="ai-code-retry"
          onClick={onRetry}
          type="button"
        >
          Повторить
        </button>
      </>
    );
  }
  return <>Код действует 5 минут</>;
};
