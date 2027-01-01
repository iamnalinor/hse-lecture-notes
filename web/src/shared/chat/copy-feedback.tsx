import { useEffect, useRef, useState } from "react";

import { alertCopyFailure, selectCopyText, writeClipboard } from "#web/api/write-clipboard.ts";

export type CopyFeedback = {
  readonly copyText: (source?: HTMLElement | null, shownText?: string) => Promise<void>;
  readonly isCopied: boolean;
};

export const useCopyFeedback = (text: string, resource: string): CopyFeedback => {
  const [state, setState] = useState({ text, isCopied: false });
  if (state.text !== text) {
    setState({ text, isCopied: false });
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

  /** `shownText` is what `source` displays when that differs from the clipboard text. */
  const copyText = async (source?: HTMLElement | null, shownText = text): Promise<void> => {
    const current = ++attemptRef.current;
    globalThis.clearTimeout(timerRef.current);
    setState({ text, isCopied: false });

    const failure = await writeClipboard(text);
    if (current !== attemptRef.current) {
      return;
    }
    if (failure !== null) {
      alertCopyFailure(resource, failure);
      if (source?.textContent === shownText) {
        selectCopyText(source);
      }
      return;
    }

    setState({ text, isCopied: true });
    timerRef.current = globalThis.setTimeout(() => {
      setState({ text, isCopied: false });
    }, 1600);
  };

  return { copyText, isCopied: state.text === text && state.isCopied };
};
