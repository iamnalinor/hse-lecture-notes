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

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { isChatConfigured } from "#web/api/chat/client.ts";
import { type ChatDocContext, parseDocContext } from "#web/domain/chat/model.ts";

import type { ChatContextValue } from "./types.ts";

import { useChatLaunch } from "../launch-store.ts";
import { setChatOpen, useIsChatOpen } from "../open-state.ts";
import { CodeLoginDialog } from "../panel/code-login-dialog.tsx";
import { useChatStream } from "../stream/use-stream.ts";
import { useRootOpenClassSync } from "../use-root-open-class.ts";
import { buildContextValue } from "./context-value.ts";
import { startNewThread } from "./new-thread.ts";
import { streamSetters } from "./stream-setters.ts";
import { useAnswerQuote } from "./use-answer-quote.ts";
import { useComposerDrafts } from "./use-composer-drafts.ts";
import { canResumeLogin, useLoginResume } from "./use-login-resume.ts";
import { chatSendActions } from "./use-send-actions.ts";
import { useShownLogin } from "./use-shown-login.ts";
import { useSourceReturn } from "./use-source-return.ts";
import { useChatAuthState, useTelegramAuthActions } from "./use-state.ts";
import { useThreadState } from "./use-thread-state.ts";
import { useTurnstile } from "./use-turnstile.ts";
import { useVisibleMessages } from "./use-visible-messages.ts";

const ChatContext = createContext<ChatContextValue | null>(null);

type SessionProps = {
  /** The page the reader is on. */
  readonly docContext: ChatDocContext;
  /** The context of the next question, unless it quotes another page. */
  readonly questionContext: ChatDocContext;
  readonly source: ReturnType<typeof useSourceReturn>;
  readonly drafts: ReturnType<typeof useComposerDrafts>;
  readonly tgAuth: ReturnType<typeof useTelegramAuthActions>;
  /** Stays true until the code dialog has faded out. */
  readonly isCodeDialogOpen: boolean;
  readonly turnstileHooks: TurnstileHooks;
  readonly turnstileOpen: boolean;
  readonly auth: ReturnType<typeof useChatAuthState>;
  readonly pageKey: string;
  readonly isOpen: boolean;
  readonly setIsOpen: Dispatch<SetStateAction<boolean>>;
};

const threadLeaver =
  ({ leaveThread }: SessionProps["drafts"], { endVisit }: SessionProps["source"]) =>
  (carryFrom?: string): void => {
    endVisit();
    leaveThread(carryFrom);
  };

const useChatSessionValue = ({
  auth,
  docContext,
  drafts,
  isCodeDialogOpen,
  pageKey,
  questionContext,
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
    ...drafts.thread,
  });

  const composer = drafts.forThread(thr.activeThreadId);
  const { text: draft, setDraft, quote } = composer;
  useAnswerQuote(composer, thr.messages);
  const stream = useChatStream(streamSetters(auth, composer, thr), turnstileHooks, auth.user?.id);
  const actions = chatSendActions({
    docContext: composer.quotePage ?? questionContext,
    draft,
    editQuestion: composer.editQuestion,
    quote,
    stream,
    thr,
    questions: composer.questions,
    block: auth.block,
    tgAuth,
  });
  const leaveThread = threadLeaver(drafts, source);
  useChatLaunch(auth.user?.id ?? null, (request) => {
    startNewThread({ detach: stream.detachActive, leaveThread, thr });
    drafts.forThread(null).addText(request.text);
  });
  useLoginResume({
    pending: drafts.migration?.resume ?? null,
    ready: canResumeLogin({ auth, isCodeDialogOpen, isOpen }, thr),
    draft,
    quote,
    activeThreadId: thr.activeThreadId,
    clear: drafts.clearResume,
    send: stream.sendQuestion,
  });

  return buildContextValue({
    source,
    messages: useVisibleMessages(composer, thr.messages),
    leaveThread,
    setFreshQuote: (value) => {
      drafts.forThread(null).addSelection(value, docContext);
    },
    draftError: composer.draftError,
    login: () => tgAuth.login(composer.onLogin),
    detach: stream.detachActive,
    auth,
    clearQuote: composer.clearQuote,
    docContext,
    draft,
    isCheckingBrowser: stream.isCheckingBrowser,
    isConfigured,
    isOpen,
    quote,
    ...actions,
    setDraft,
    setIsOpen,
    setQuote: (value) => {
      composer.setQuote(value, docContext);
    },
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
  const source = useSourceReturn(location.pathname, owner, isOpen);
  const drafts = useComposerDrafts(auth.user);
  const tgAuth = useTelegramAuthActions({
    ...widgets,
    isOpen,
    setQuestionLimit: auth.setQuestionLimit,
  });
  const shownLogin = useShownLogin(tgAuth.codeLogin, widgets.turnstileOpen);
  return (
    <>
      <ChatDocSessionProvider
        auth={auth}
        docContext={parseDocContext(general ? "/" : location.pathname)}
        drafts={drafts}
        isCodeDialogOpen={tgAuth.codeLogin !== null || shownLogin.content !== null}
        isOpen={isOpen}
        key={owner}
        pageKey={owner}
        questionContext={parseDocContext(general ? "/" : source.askedFrom)}
        setIsOpen={setIsOpen}
        source={source}
        tgAuth={tgAuth}
        turnstileHooks={widgets.turnstileHooks}
        turnstileOpen={widgets.turnstileOpen}
      >
        {children}
      </ChatDocSessionProvider>
      {/* Outside the keyed session: the login that replaces it must not remount the open dialog. */}
      <CodeLoginDialog login={tgAuth} shown={shownLogin} turnstileOpen={widgets.turnstileOpen} />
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
