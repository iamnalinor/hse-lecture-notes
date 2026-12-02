import {
  createContext,
  type Dispatch,
  type JSX,
  type ReactNode,
  type SetStateAction,
  use,
  useState,
} from "react";
import { useLocation } from "react-router";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { isChatConfigured } from "#web/api/chat/client.ts";
import { cancelActiveTurnstile, type TurnstileHooks } from "#web/api/chat/widgets.ts";

import type { ChatContextValue } from "./types.ts";

import { useChatLaunch } from "../launch-store.ts";
import { setChatOpen, useIsChatOpen } from "../open-state.ts";
import { TurnstileModal } from "../panel/turnstile-modal.tsx";
import { useChatStream } from "../stream/use-stream.ts";
import { useRootOpenClassSync } from "../use-root-open-class.ts";
import { buildContextValue } from "./context-value.ts";
import { startNewThread } from "./new-thread.ts";
import { streamSetters } from "./stream-setters.ts";
import { useAnswerQuote } from "./use-answer-quote.ts";
import { useComposerDrafts } from "./use-composer-drafts.ts";
import { canResumeLogin, useLoginResume } from "./use-login-resume.ts";
import { chatSendActions } from "./use-send-actions.ts";
import { useSourceReturn } from "./use-source-return.ts";
import { useChatAuthState, useTelegramAuthActions } from "./use-state.ts";
import { useThreadState } from "./use-thread-state.ts";
import { useTurnstile } from "./use-turnstile.ts";

const ChatContext = createContext<ChatContextValue | null>(null);

const visibleMessages = (
  thr: ReturnType<typeof useThreadState>,
  composer: ReturnType<ReturnType<typeof useComposerDrafts>["forThread"]>,
): readonly ChatMessage[] => {
  const unconfirmed = composer.unconfirmed.filter(
    (pending) =>
      !thr.isStreaming &&
      thr.messages.every((message) => message.pendingRequestId !== pending.pendingRequestId),
  );
  return unconfirmed.length === 0 && composer.unsent === null
    ? thr.messages
    : [...unconfirmed, ...thr.messages, ...(composer.unsent === null ? [] : [composer.unsent])];
};

type SessionProps = {
  readonly source: ReturnType<typeof useSourceReturn>;
  readonly drafts: ReturnType<typeof useComposerDrafts>;
  readonly tgAuth: ReturnType<typeof useTelegramAuthActions>;
  readonly turnstileHooks: TurnstileHooks;
  readonly turnstileOpen: boolean;
  readonly auth: ReturnType<typeof useChatAuthState>;
  readonly pageKey: string;
  readonly isOpen: boolean;
  readonly setIsOpen: Dispatch<SetStateAction<boolean>>;
};

const useChatSessionValue = ({
  auth,
  drafts,
  pageKey,
  source,
  isOpen,
  setIsOpen,
  tgAuth,
  turnstileHooks,
  turnstileOpen,
}: SessionProps): ChatContextValue => {
  const isConfigured = isChatConfigured();

  const thr = useThreadState({
    isOpen,
    isConfigured,
    pageKey,
    preferredThreadId: drafts.migration?.threadId,
    readingSource: source.readingSource,
  });

  const composer = drafts.forThread(thr.activeThreadId);
  const { text: draft, setDraft, quote, setQuote, unsent } = composer;
  useAnswerQuote(composer, thr.messages);
  const stream = useChatStream(streamSetters(auth, composer, thr), turnstileHooks, auth.user?.id);
  const actions = chatSendActions({
    docContext: source.composerDoc,
    draft,
    maxQuestionChars: auth.maxQuestionChars,
    editUnsent: composer.editUnsent,
    quote,
    stream,
    thr,
    unconfirmed: composer.unconfirmed,
    unsent,
    block: auth.block,
    tgAuth,
  });
  const leaveThread = (isFresh: boolean, from?: string) => {
    drafts.leaveThread(isFresh, from, source.readerPage);
  };
  useChatLaunch((request) => {
    source.endVisit();
    startNewThread({ detach: stream.detachActive, leaveThread, thr });
    drafts.forThread(null, source.readerPage).setDraft(request.text);
  });
  useLoginResume({
    pending: drafts.migration?.resume ?? null,
    ready: canResumeLogin({ isOpen, auth }, thr),
    draft,
    quote,
    activeThreadId: thr.activeThreadId,
    clear: drafts.clearResume,
    send: stream.sendQuestion,
  });

  return buildContextValue({
    source,
    messages: visibleMessages(thr, composer),
    leaveThread,
    setFreshQuote: (value) => {
      drafts.forThread(null, source.readerPage).setQuote(value);
    },
    draftError: composer.draftError,
    login: () => tgAuth.login(composer.onLogin),
    detach: stream.detachActive,
    auth,
    docContext: source.docContext,
    draft,
    isCheckingBrowser: stream.isCheckingBrowser,
    isConfigured,
    isOpen,
    quote,
    ...actions,
    setDraft,
    setIsOpen,
    setQuote,
    stop: stream.stopActive,
    tgAuth,
    thr,
    turnstileOpen,
  });
};

const ChatDocSessionProvider = ({
  children,
  ...props
}: SessionProps & { readonly children: ReactNode }): JSX.Element => {
  const value = useChatSessionValue(props);
  return <ChatContext value={value}>{children}</ChatContext>;
};

export const ChatProvider = ({
  children,
  general = false,
  sharedOpen = false,
}: {
  readonly children: ReactNode;
  readonly general?: boolean;
  readonly sharedOpen?: boolean;
}): JSX.Element => {
  const location = useLocation();
  const auth = useChatAuthState();
  const [localOpen, setLocalOpen] = useState(false);
  const isShared = useIsChatOpen();
  const isOpen = sharedOpen ? isShared : localOpen;
  const setIsOpen = sharedOpen ? setChatOpen : setLocalOpen;
  useRootOpenClassSync(isOpen);
  const widgets = useTurnstile(isOpen);

  const owner = String(auth.user?.id ?? "guest");
  const source = useSourceReturn(location.pathname, owner, { isOpen, general });
  const drafts = useComposerDrafts(source.page, auth.user);
  const tgAuth = useTelegramAuthActions({
    ...widgets,
    setBlock: auth.setBlock,
    setDegraded: auth.setDegraded,
    setQuestionLimit: auth.setQuestionLimit,
    applyLogin: auth.applyLogin,
  });
  return (
    <>
      <ChatDocSessionProvider
        auth={auth}
        drafts={drafts}
        isOpen={isOpen}
        key={owner}
        pageKey={owner}
        setIsOpen={setIsOpen}
        source={source}
        tgAuth={tgAuth}
        turnstileHooks={widgets.turnstileHooks}
        turnstileOpen={widgets.turnstileOpen}
      >
        {children}
      </ChatDocSessionProvider>
      {isChatConfigured() && (
        <TurnstileModal
          cancelTurnstile={cancelActiveTurnstile}
          turnstileOpen={isOpen && widgets.turnstileOpen}
        />
      )}
    </>
  );
};

export const useChat = (): ChatContextValue => {
  const ctx = use(ChatContext);
  if (ctx === null) {
    throw new Error("useChat must be used inside ChatProvider");
  }
  return ctx;
};
