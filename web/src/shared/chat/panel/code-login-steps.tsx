import { type JSX, useRef } from "react";

import type { CodeLoginBot } from "../session/use-code-login.ts";

import { CopyButton } from "../copy-button.tsx";
import { useCopyFeedback } from "../copy-feedback.tsx";

const BotHandle = ({ username }: { readonly username: string }): JSX.Element => {
  const handle = `@${username}`;
  const botRef = useRef<HTMLSpanElement>(null);
  const feedback = useCopyFeedback(handle, "Имя бота");
  return (
    <>
      <span className={feedback.isCopied ? "ai-agent-url is-done" : "ai-agent-url"} ref={botRef}>
        {feedback.isCopied ? "Скопировано" : handle}
      </span>
      <CopyButton
        ariaLabel="Копировать имя бота"
        className="ai-agent-copy"
        copiedAnnouncement="Имя бота скопировано"
        copiedAriaLabel="Имя бота скопировано"
        feedback={feedback}
        getSource={() => botRef.current}
        title="Копировать имя бота"
      />
    </>
  );
};

type BotStepsProps = {
  readonly bot: CodeLoginBot;
  /** The code is accepted: whatever is left of finding the bot no longer matters. */
  readonly isAccepted: boolean;
  readonly onRetry: () => void;
};

const BotField = ({ bot, isAccepted, onRetry }: BotStepsProps): JSX.Element | null => {
  if (bot.kind === "ready") {
    return <BotHandle username={bot.username} />;
  }
  if (isAccepted) {
    return null;
  }
  if (bot.kind === "loading") {
    return (
      <span aria-hidden="true" className="ai-agent-url">
        <span className="ai-code-checking">
          <span className="ai-spin" />
          Узнаем имя бота…
        </span>
      </span>
    );
  }
  return (
    <span className="ai-agent-url" role="alert">
      {`Не удалось узнать имя бота: ${bot.detail.replace(/\.$/u, "")}. `}
      <button
        aria-label="Повторить загрузку имени бота"
        className="ai-code-retry"
        onClick={onRetry}
        type="button"
      >
        Повторить
      </button>
    </span>
  );
};

/** For a screen reader: the focus is on the code while the name arrives above it. */
const botAnnouncement = (bot: CodeLoginBot, isAccepted: boolean): string => {
  if (isAccepted || bot.kind === "failed") {
    return "";
  }
  return bot.kind === "loading" ? "Узнаем имя бота…" : `Имя бота: @${bot.username}`;
};

export const BotSteps = ({ bot, isAccepted, onRetry }: BotStepsProps): JSX.Element => {
  const fieldRef = useRef<HTMLDivElement>(null);
  return (
    <ol className="ai-code-steps">
      <li>
        <span>1</span>
        <div>
          Найди бота в Telegram
          <div className="ai-agent-field ai-code-bot-field" ref={fieldRef} tabIndex={-1}>
            <BotField
              bot={bot}
              isAccepted={isAccepted}
              onRetry={() => {
                // The pressed button goes away, and the code field may be locked by a check.
                fieldRef.current?.focus({ preventScroll: true });
                onRetry();
              }}
            />
          </div>
          <span className="sr-only" role="status">
            {botAnnouncement(bot, isAccepted)}
          </span>
        </div>
      </li>
      <li>
        <span>2</span>
        <div>Нажми «Старт» или отправь /start, бот пришлет код</div>
      </li>
      <li>
        <span>3</span>
        <div>Введи код здесь</div>
      </li>
    </ol>
  );
};
