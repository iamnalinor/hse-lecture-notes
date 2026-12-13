import { type JSX, useEffect, useRef, useState } from "react";

import { redactCredentialFields } from "#web/domain/credential-redaction.ts";

const browserReason = (error: unknown): string => {
  const name = error instanceof Error ? error.name : "";
  const thrownText = typeof error === "string" ? error : "";
  const message = error instanceof Error ? error.message : thrownText;
  const details = [name, message].filter((part) => part.trim() !== "").join(" · ");
  return details === "" ? "Браузер не сообщил причину" : redactCredentialFields(details);
};

const writeClipboard = async (text: string): Promise<null | string> => {
  try {
    const browser: { readonly clipboard?: Partial<Clipboard> } = globalThis.navigator;
    const { clipboard } = browser;
    if (typeof clipboard?.writeText !== "function") {
      return "API буфера обмена недоступен";
    }
    await clipboard.writeText(text);
    return null;
  } catch (error) {
    return browserReason(error);
  }
};

export const useCopyFeedback = (text: string) => {
  type Result = { readonly failure: null | string };
  type CopyState = { readonly text: string; readonly result: null | Result };
  const [state, setState] = useState<CopyState>({ text, result: null });
  if (state.text !== text) {
    setState({ text, result: null });
  }
  const attemptRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof globalThis.setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      attemptRef.current += 1;
      globalThis.clearTimeout(timerRef.current);
    },
    [text],
  );

  const copyText = async (): Promise<void> => {
    const current = ++attemptRef.current;
    globalThis.clearTimeout(timerRef.current);
    setState({ text, result: null });

    const failure = await writeClipboard(text);
    if (current !== attemptRef.current) {
      return;
    }
    setState({ text, result: { failure } });
    if (failure === null) {
      timerRef.current = globalThis.setTimeout(() => {
        setState({ text, result: null });
      }, 1800);
    }
  };

  const currentResult = state.text === text ? state.result : null;
  return {
    copyText,
    failure: currentResult?.failure ?? null,
    isCopied: currentResult?.failure === null,
  };
};

type CopyFailureProps = {
  readonly reason: null | string;
  readonly resource: string;
  readonly text: string;
};

export const CopyFailure = ({ reason, resource, text }: CopyFailureProps): JSX.Element | null =>
  reason === null ? null : (
    <div className="ai-copy-failure">
      <div role="status">
        <strong>Не удалось скопировать</strong>
        <div className="ai-copy-reason">{`Копирование · ${resource} · ${reason}`}</div>
      </div>
      <div>
        <span>Текст для ручного копирования</span>
        <pre
          aria-label="Текст для ручного копирования"
          aria-multiline="true"
          aria-readonly="true"
          onFocus={(event) => {
            const selection = globalThis.getSelection();
            if (selection === null) {
              return;
            }
            const range = document.createRange();
            range.selectNodeContents(event.currentTarget);
            selection.removeAllRanges();
            selection.addRange(range);
          }}
          role="textbox"
          tabIndex={0}
        >
          {text}
        </pre>
      </div>
    </div>
  );
