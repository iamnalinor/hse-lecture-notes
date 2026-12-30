import { type JSX, useRef } from "react";

import { CopyButton } from "../copy-button.tsx";
import { useCopyFeedback } from "../copy-feedback.tsx";

export const BotSteps = ({ botUsername }: { readonly botUsername: string }): JSX.Element => {
  const handle = `@${botUsername}`;
  const botRef = useRef<HTMLSpanElement>(null);
  const feedback = useCopyFeedback(handle, "Имя бота");
  return (
    <ol className="ai-code-steps">
      <li>
        <span>1</span>
        <div>
          Найди бота в Telegram
          <div className="ai-agent-field ai-code-bot-field">
            <span
              className={feedback.isCopied ? "ai-agent-url is-done" : "ai-agent-url"}
              ref={botRef}
            >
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
};
