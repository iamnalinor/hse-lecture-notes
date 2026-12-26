import { useEffect, useRef, useState } from "react";

import { alertCopyFailure, selectCopyText, writeClipboard } from "#web/api/write-clipboard.ts";

export const useCopyFeedback = (text: string, resource: string) => {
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

  const copyText = async (source?: HTMLElement | null): Promise<void> => {
    const current = ++attemptRef.current;
    globalThis.clearTimeout(timerRef.current);
    setState({ text, isCopied: false });

    const failure = await writeClipboard(text);
    if (current !== attemptRef.current) {
      return;
    }
    if (failure !== null) {
      alertCopyFailure(resource, failure);
      // Code blocks show `\r\n` as `\n`.
      if (source?.textContent === text.replaceAll("\r\n", "\n")) {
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
