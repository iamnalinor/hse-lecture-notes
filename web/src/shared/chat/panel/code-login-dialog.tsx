import {
  type ChangeEvent,
  type ClipboardEvent,
  type JSX,
  useEffect,
  useRef,
  useState,
} from "react";

import { ModalDialog } from "#web/shared/ui/modal-dialog.tsx";

import type { CodeLoginStatus } from "../session/use-code-login.ts";

import { CopyButton } from "../copy-button.tsx";
import { useCopyFeedback } from "../copy-feedback.tsx";
import { useChat } from "../session/context.tsx";

const CELL_INDEXES = [0, 1, 2, 3, 4, 5] as const;
const noop = (): void => undefined;
const noopSubmit = (): Promise<void> => Promise.resolve();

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

const isErrorStatus = (status: CodeLoginStatus): boolean =>
  status.kind === "invalid" || status.kind === "network" || status.kind === "rate_limited";

const statusClassName = (status: CodeLoginStatus): string => {
  if (status.kind === "ok") {
    return "ai-code-otp is-ok";
  }
  if (isErrorStatus(status)) {
    return "ai-code-otp is-bad";
  }
  return status.kind === "checking" ? "ai-code-otp is-busy" : "ai-code-otp";
};

const StatusMessage = ({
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
    return <>Готово, входим</>;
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
        <button className="ai-code-retry" onClick={onRetry} type="button">
          Повторить
        </button>
      </>
    );
  }
  return <>Код действует 5 минут</>;
};

const BotSteps = ({ botUsername }: { readonly botUsername: string }): JSX.Element => {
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

const useOtpInput = ({
  hasError,
  isLocked,
  onClearStatus,
  onSubmit,
  status,
  turnstileOpen,
}: {
  readonly hasError: boolean;
  readonly isLocked: boolean;
  readonly onClearStatus: () => void;
  readonly onSubmit: (code: string) => Promise<void>;
  readonly status: CodeLoginStatus;
  readonly turnstileOpen: boolean;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSubmittedRef = useRef<null | string>(null);
  const prevStatusRef = useRef<CodeLoginStatus["kind"]>(status.kind);
  const [digits, setDigits] = useState("");
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    const wasChecking = prevStatusRef.current === "checking";
    prevStatusRef.current = status.kind;
    if (wasChecking && !turnstileOpen && isErrorStatus(status)) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [status, turnstileOpen]);

  const applyDigits = (next: string): void => {
    setDigits(next);
    if (hasError) {
      onClearStatus();
    }
    if (next.length < 6) {
      lastSubmittedRef.current = null;
      return;
    }
    if (lastSubmittedRef.current === next) {
      return;
    }
    lastSubmittedRef.current = next;
    void onSubmit(next);
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isLocked) {
      return;
    }
    const raw = event.target.value.replaceAll(/\D/gu, "");
    applyDigits(hasError && raw.length > 6 ? raw.slice(6, 12) : raw.slice(0, 6));
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>): void => {
    if (isLocked) {
      return;
    }
    const pasted = event.clipboardData.getData("text").replaceAll(/\D/gu, "").slice(0, 6);
    if (pasted === "") {
      return;
    }
    event.preventDefault();
    lastSubmittedRef.current = null;
    applyDigits(pasted);
  };

  const onRetry = (): void => {
    if (isLocked || digits.length !== 6) {
      return;
    }
    lastSubmittedRef.current = digits;
    void onSubmit(digits);
  };

  return { digits, inputRef, isFocused, onChange, onPaste, onRetry, setIsFocused };
};

const OtpSection = ({
  onClearStatus,
  onSubmit,
  status,
  turnstileOpen,
}: {
  readonly onClearStatus: () => void;
  readonly onSubmit: (code: string) => Promise<void>;
  readonly status: CodeLoginStatus;
  readonly turnstileOpen: boolean;
}): JSX.Element => {
  const isLocked = status.kind === "checking" || status.kind === "ok";
  const hasError = isErrorStatus(status);
  const { digits, inputRef, isFocused, onChange, onPaste, onRetry, setIsFocused } = useOtpInput({
    hasError,
    isLocked,
    onClearStatus,
    onSubmit,
    status,
    turnstileOpen,
  });
  const activeCell = isFocused && status.kind === "idle" ? Math.min(digits.length, 5) : -1;

  return (
    <div className={statusClassName(status)}>
      <div className="ai-otp">
        <div aria-hidden="true" className="ai-otp-cells">
          {CELL_INDEXES.map((index) => (
            <span className="contents" key={index}>
              {index === 3 && <span className="ai-otp-gap" />}
              <span className={index === activeCell ? "ai-otp-cell is-on" : "ai-otp-cell"}>
                {digits[index] ?? ""}
              </span>
            </span>
          ))}
        </div>
        <input
          aria-describedby="ai-code-status"
          aria-invalid={hasError || undefined}
          aria-label="Код из Telegram"
          autoComplete="one-time-code"
          disabled={isLocked}
          id="ai-code-input"
          inputMode="numeric"
          onBlur={() => {
            setIsFocused(false);
          }}
          onChange={onChange}
          onFocus={() => {
            setIsFocused(true);
          }}
          onPaste={onPaste}
          ref={inputRef}
          type="text"
          value={digits}
        />
      </div>
      <p aria-live="polite" className="ai-code-msg" id="ai-code-status" role="status">
        <StatusMessage onRetry={onRetry} status={status} />
      </p>
    </div>
  );
};

export const CodeLoginDialog = (): JSX.Element | null => {
  const {
    clearCodeLoginStatus = noop,
    closeCodeLogin = noop,
    codeLogin,
    submitLoginCode = noopSubmit,
    turnstileOpen,
  } = useChat();
  const isOpen = codeLogin !== null && codeLogin !== undefined;

  return (
    <ModalDialog
      cardClassName="ai-code-card"
      initialFocusSelector="#ai-code-input"
      isOpen={isOpen}
      onClose={closeCodeLogin}
      title="Вход через Telegram"
      titleId="ai-code-title"
    >
      {isOpen && (
        <>
          <BotSteps botUsername={codeLogin.botUsername} key={codeLogin.botUsername} />
          <OtpSection
            key={`otp:${codeLogin.botUsername}`}
            onClearStatus={clearCodeLoginStatus}
            onSubmit={submitLoginCode}
            status={codeLogin.status}
            turnstileOpen={turnstileOpen}
          />
        </>
      )}
    </ModalDialog>
  );
};
