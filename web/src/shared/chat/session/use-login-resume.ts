import { useEffect, useRef } from "react";

import type { ChatQuote } from "#web/domain/chat/model.ts";

import type { SendArgs, UnsentQuestion } from "../stream/types.ts";
import type { useChatAuthState } from "./use-state.ts";
import type { useThreadState } from "./use-thread-state.ts";

import { repeatArgs } from "../stream/helpers.ts";

type Options = {
  readonly pending: null | UnsentQuestion;
  readonly ready: boolean;
  readonly draft: string;
  readonly quote: ChatQuote | null;
  readonly activeThreadId: null | string;
  readonly clear: () => void;
  readonly send: (args: SendArgs) => Promise<void>;
};
export const useLoginResume = ({
  pending,
  ready,
  draft,
  quote,
  activeThreadId,
  clear,
  send,
}: Options): void => {
  const claimedRef = useRef<null | string>(null);
  useEffect(() => {
    if (!ready || pending === null || claimedRef.current === pending.id) {
      return;
    }
    claimedRef.current = pending.id;
    clear();
    // Resume only if the reader has left the draft and its thread untouched.
    // the reader moved on, so it is not sent behind their back.
    if (quote !== null || draft.trim() !== "" || activeThreadId !== pending.threadId) {
      return;
    }
    void send(repeatArgs(pending));
  }, [activeThreadId, clear, draft, pending, quote, ready, send]);
};

/** A login that interrupted a question resumes it once the panel shows a signed-in, idle thread. */
export const canResumeLogin = (
  {
    auth,
    isCodeDialogOpen,
    isOpen,
  }: {
    readonly auth: ReturnType<typeof useChatAuthState>;
    /** Sending may raise the browser check, which must not cover the accepted code. */
    readonly isCodeDialogOpen: boolean;
    readonly isOpen: boolean;
  },
  thr: ReturnType<typeof useThreadState>,
): boolean =>
  isOpen &&
  !isCodeDialogOpen &&
  auth.user !== null &&
  auth.block === null &&
  !thr.isThreadLoading &&
  !thr.isThreadFailed &&
  !thr.isStreaming;
