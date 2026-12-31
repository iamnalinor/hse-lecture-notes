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

type BotStepsProps = { readonly bot: CodeLoginBot; readonly onRetry: () => void };

const BotField = ({ bot, onRetry }: BotStepsProps): JSX.Element => {
  if (bot.kind === "ready") {
    return <BotHandle username={bot.username} />;
  }
  if (bot.kind === "loading") {
    return (
      <span className="ai-agent-url" role="status">
        <span className="ai-code-checking">
          <span aria-hidden="true" className="ai-spin" />
          Узнаем имя бота…
        </span>
      </span>
    );
  }
  return (
    <span className="ai-agent-url" role="alert">
      {`Не удалось узнать имя бота: ${bot.detail.replace(/\.$/u, "")}. `}
      <button className="ai-code-retry" onClick={onRetry} type="button">
        Повторить
      </button>
    </span>
  );
};

export const BotSteps = ({ bot, onRetry }: BotStepsProps): JSX.Element => (
  <ol className="ai-code-steps">
    <li>
      <span>1</span>
      <div>
        Найди бота в Telegram
        <div className="ai-agent-field ai-code-bot-field">
          <BotField bot={bot} onRetry={onRetry} />
        </div>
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
