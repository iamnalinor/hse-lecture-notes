import { useLayoutEffect, useRef } from "react";

import { canQuotePage, type ChatMessage } from "#web/domain/chat/model.ts";
import { failureDetail } from "#web/domain/failure.ts";
import { RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";
import { useStableCallback } from "#web/shared/ui/use-stable-callback.ts";

import { ChatEmptyView } from "../panel/parts.tsx";
import { useChat } from "../session/context.tsx";
import { ChatLoadError, threadLoadFailure } from "../shell/chat-load-error.tsx";
import { ChatMessagesSkeleton, NewChatSkeleton } from "../shell/chat-skeleton.tsx";
import { ChatMessageView } from "./message-view.tsx";

const EarlierMessagesButton = () => {
  const chat = useChat();
  const anchorRef = useRef<null | { element: Element; top: number }>(null);
  const first = chat.messages[0]?.id;
  useLayoutEffect(() => {
    const snapshot = anchorRef.current;
    if (snapshot === null || chat.earlierStatus === "loading") {
      return;
    }
    anchorRef.current = null;
    const scroll = snapshot.element.closest(".ai-scroll");
    if (scroll !== null && snapshot.element.isConnected) {
      scroll.scrollTop += snapshot.element.getBoundingClientRect().top - snapshot.top;
    }
  }, [first, chat.earlierStatus]);
  if (!chat.hasEarlier) {
    return null;
  }
  return (
    <div className="text-center">
      <button
        aria-busy={chat.earlierStatus === "loading"}
        className="relative mx-auto block underline disabled:text-muted"
        disabled={chat.earlierStatus === "loading"}
        onClick={(event) => {
          const element = event.currentTarget.closest(".ai-log")?.querySelector(".ai-msg");
          if (element !== undefined && element !== null) {
            anchorRef.current = { element, top: element.getBoundingClientRect().top };
          }
          void chat.loadEarlier();
        }}
        type="button"
      >
        {chat.earlierStatus === "error" ? (
          <span className="inline-flex max-w-full items-center gap-1">
            <RotateCwIcon />
            Повторить загрузку предыдущих сообщений
          </span>
        ) : (
          <>
            {chat.earlierStatus === "loading" && (
              <span className="absolute inset-y-0 right-full mr-2 flex items-center">
                <Spinner />
              </span>
            )}
            Показать предыдущие сообщения
          </>
        )}
      </button>
      {chat.earlierStatus === "error" && (
        <p className="ai-error-detail wrap-anywhere" role="status">
          {chat.earlierError}
        </p>
      )}
    </div>
  );
};

export const ChatLog = ({
  onJumpToBlock,
}: {
  readonly onJumpToBlock: (target: string) => void;
}) => {
  const chat = useChat();
  const retryMessage = useStableCallback((id: string): void => {
    void chat.retryMessage(id);
  });
  if (chat.isThreadLoading) {
    return chat.activeThreadId === null ? (
      <NewChatSkeleton hasHint={canQuotePage(chat.docContext)} />
    ) : (
      <ChatMessagesSkeleton />
    );
  }
  if (chat.threadFailure !== null) {
    return (
      <ChatLoadError
        detail={failureDetail(chat.threadFailure)}
        failure={threadLoadFailure(chat.threadFailure)}
        onRetry={chat.retryThread}
      />
    );
  }
  if (chat.messages.length === 0) {
    return <ChatEmptyView />;
  }
  const last = chat.messages.at(-1);
  const canRetryQuestion = !chat.isStreaming && chat.block === null;
  const canRetryAnswer = !chat.isStreaming && chat.messages.at(-2)?.role === "user";
  const canRetryMessage = (message: ChatMessage): boolean =>
    message.role === "user"
      ? canRetryQuestion && message.unsent !== undefined
      : canRetryAnswer && message === last;
  return (
    <>
      <EarlierMessagesButton />
      {chat.messages.map((message) => (
        <ChatMessageView
          canRetry={canRetryMessage(message)}
          isBackgroundResponse={chat.isStreaming && !chat.canStop && message === last}
          isCheckingBrowser={chat.isCheckingBrowser && message === last}
          isRetrying={chat.isStreaming && message === last && message.status === "error"}
          key={message.renderKey ?? message.id}
          message={message}
          onJumpToBlock={onJumpToBlock}
          onRetry={retryMessage}
          threadId={chat.activeThreadId}
        />
      ))}
    </>
  );
};
