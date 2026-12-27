import { type JSX, memo, useMemo } from "react";

import { type ChatMessage, toPlainCopyText } from "#web/domain/chat/model.ts";
import { paths } from "#web/domain/paths.ts";
import { RotateCwIcon } from "#web/shared/ui/icons.tsx";

import { useCopyFeedback } from "../copy-feedback.tsx";
import { AlertIcon, CheckIcon, CopyIcon, RetryIcon } from "../icons.tsx";
import { isMaterialLink } from "./markdown-parse.ts";
import { ChatMarkdown, InlineTeX, MessageMaterialPathContext } from "./markdown.tsx";
import { ChatQuoteCard } from "./quote-card.tsx";
import { RetryAnswerButton } from "./retry-answer-button.tsx";
import { ChatStepsBlock } from "./steps.tsx";

type FootActionsProps = {
  readonly isStopped: boolean;
  readonly contentTex: string;
  readonly canRetry: boolean;
  readonly onRetry: () => void;
};

const CopyAnswerButton = ({ contentTex }: Pick<FootActionsProps, "contentTex">): JSX.Element => {
  const text = useMemo(() => toPlainCopyText(contentTex), [contentTex]);
  const { copyText, isCopied } = useCopyFeedback(text, "Ответ чата");

  return (
    <span className={isCopied ? "ai-copy is-done" : "ai-copy"}>
      <button
        aria-label="Скопировать ответ"
        className="ai-icon-btn"
        onClick={(event) => {
          const answer = event.currentTarget
            .closest(".ai-msg")
            ?.querySelector<HTMLElement>(".ai-answer");
          void copyText(answer);
        }}
        title="Скопировать"
        type="button"
      >
        <span className="ai-ico-swap">
          <CopyIcon />
          <CheckIcon />
        </span>
      </button>
      <span aria-hidden="true" className="ai-tip">
        Скопировано
      </span>
    </span>
  );
};

const AssistantFootActions = ({
  contentTex,
  canRetry,
  isStopped,
  onRetry,
}: FootActionsProps): JSX.Element => (
  <div className="ai-foot ai-flow">
    <div className={isStopped ? "ai-actions ai-actions-stopped" : "ai-actions"}>
      {canRetry && isStopped && <RetryAnswerButton onRetry={onRetry} />}
      {contentTex !== "" && <CopyAnswerButton contentTex={contentTex} />}
      {canRetry && !isStopped && (
        <button
          aria-label="Ответить заново"
          className="ai-icon-btn"
          onClick={onRetry}
          title="Ответить заново"
          type="button"
        >
          <RetryIcon />
        </button>
      )}
    </div>
  </div>
);

type Props = {
  readonly canRetry: boolean;
  /** The retry of this failed answer is waiting for the server. */
  readonly isRetrying?: boolean | undefined;
  readonly isCheckingBrowser?: boolean;
  readonly isBackgroundResponse?: boolean;
  readonly message: ChatMessage;
  readonly onJumpToBlock: (blockId: string) => void;
  readonly onRetry: (messageId: string) => void;
  /** The open chat, shown with a failed answer so the failure can be traced in the logs. */
  readonly threadId?: null | string | undefined;
};

const UserMessageView = ({
  message,
  onJumpToBlock,
  canRetry,
  onRetry,
}: Pick<Props, "canRetry" | "message" | "onJumpToBlock" | "onRetry">): JSX.Element => {
  const { quote } = message;
  const blockId = quote?.blockId;
  return (
    <div className="ai-msg ai-user ai-enter">
      {quote !== null && (
        <ChatQuoteCard
          onClick={
            blockId === undefined
              ? undefined
              : () => {
                  onJumpToBlock(blockId);
                }
          }
          quote={quote}
        />
      )}
      <div className="ai-bubble">
        <InlineTeX text={message.contentTex} />
      </div>
      {message.unsent !== undefined && (
        <div className="ai-unsent" role="status">
          {message.unsent.kind === "unconfirmed" ? "Отправка не подтверждена" : "Не отправлено"}
          {canRetry && (
            <button
              className="ai-unsent-retry"
              onClick={() => {
                onRetry(message.id);
              }}
              type="button"
            >
              {message.unsent.kind === "to-edit" ? (
                "Редактировать"
              ) : (
                <span className="inline-flex items-center gap-1">
                  <RotateCwIcon />
                  Повторить
                </span>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const traceIds = (threadId: null | string | undefined, runId: null | string): null | string => {
  const ids = [
    threadId === null || threadId === undefined || threadId === "" ? null : `Чат ${threadId}`,
    runId === null ? null : `запуск ${runId}`,
  ].filter((part) => part !== null);
  return ids.length === 0 ? null : ids.join(" · ");
};

const MessageError = ({
  message,
  canRetry,
  isRetrying,
  onRetry,
  threadId,
}: Pick<Props, "canRetry" | "isRetrying" | "message" | "threadId"> & {
  onRetry: () => void;
}): JSX.Element => {
  const ids = traceIds(threadId, message.runId);
  return (
    <div className="ai-error">
      <div className="ai-error-row">
        <AlertIcon />
        <div>
          Не удалось получить ответ
          <div className="ai-error-detail">
            {message.errorMessage ?? "Сервер не передал причину"}
          </div>
          {ids !== null && <div className="ai-error-ids">{ids}</div>}
        </div>
      </div>
      {isRetrying === true ? (
        <button aria-busy="true" className="ai-btn ai-btn-2" disabled type="button">
          <span aria-hidden="true" className="ai-spin" />
          Повторить
        </button>
      ) : (
        canRetry && <RetryAnswerButton isFailure onRetry={onRetry} />
      )}
    </div>
  );
};

const interruptedCaption = ({ status, errorMessage }: ChatMessage): null | string => {
  if (status === "stopped") {
    return "Ответ остановлен";
  }
  return status === "incomplete" ? (errorMessage ?? "Ответ не завершен") : null;
};

const AssistantContent = ({
  message,
  canRetry,
  isRetrying,
  onRetry,
  onJumpToBlock,
  threadId,
}: Pick<Props, "canRetry" | "isRetrying" | "message" | "onJumpToBlock" | "threadId"> & {
  onRetry: () => void;
}): JSX.Element | null => {
  if (
    message.status === "error" ||
    (message.status === "incomplete" && message.contentTex === "")
  ) {
    return (
      <MessageError
        canRetry={canRetry}
        isRetrying={isRetrying}
        message={message}
        onRetry={onRetry}
        threadId={threadId}
      />
    );
  }
  const caption = interruptedCaption(message);
  return (
    <>
      {message.contentTex !== "" && (
        <ChatMarkdown
          isStreaming={message.status === "running"}
          onJumpToBlock={onJumpToBlock}
          text={message.contentTex}
        />
      )}
      {(message.status === "done" || message.status === "running") &&
        message.errorMessage !== null && (
          <p className="ai-error-detail" role="status">
            {message.errorMessage}
          </p>
        )}
      {caption !== null && (
        <div className="ai-stopped ai-fade" role="status">
          {caption}
        </div>
      )}
    </>
  );
};

const AssistantMessageView = ({
  canRetry,
  isRetrying,
  isCheckingBrowser,
  isBackgroundResponse,
  message,
  onJumpToBlock,
  onRetry,
  threadId,
}: Props): JSX.Element => {
  const isRunningSteps =
    message.status === "running" && (message.contentTex === "" || isBackgroundResponse === true);
  const isStopped = message.status === "stopped" || message.status === "incomplete";
  const isFinished = message.status === "done" || isStopped;
  const retrySelf = (): void => {
    onRetry(message.id);
  };

  return (
    <div className="ai-msg ai-asst ai-enter">
      <ChatStepsBlock
        isBackgroundResponse={isBackgroundResponse === true}
        isCheckingBrowser={isCheckingBrowser === true}
        isRunningSteps={isRunningSteps}
        isStopped={message.status === "stopped"}
        onJumpToBlock={onJumpToBlock}
        steps={message.steps}
      />
      <div className="ai-body ai-flow" data-answer-id={isFinished ? message.id : undefined}>
        <AssistantContent
          canRetry={canRetry}
          isRetrying={isRetrying}
          message={message}
          onJumpToBlock={onJumpToBlock}
          onRetry={retrySelf}
          threadId={threadId}
        />
      </div>
      {isFinished && (message.contentTex !== "" || (message.status === "stopped" && canRetry)) && (
        <AssistantFootActions
          canRetry={canRetry}
          contentTex={message.contentTex}
          isStopped={message.status === "stopped"}
          onRetry={retrySelf}
        />
      )}
    </div>
  );
};

/**
Exact `.ai-msg` user/assistant message view from prototype.html. Memoized: the chat state changes with every typed
character and every streamed piece, and a long answer is costly to typeset again.
*/
export const ChatMessageView = memo((props: Props): JSX.Element => {
  const page = props.message.page;
  const path = useMemo(
    () => (page.docId === "" ? "" : paths.lecture(page.course, page.docId)),
    [page],
  );
  const jump = (target: string): void => {
    props.onJumpToBlock(path === "" || isMaterialLink(target) ? target : `${path}#${target}`);
  };
  return (
    <MessageMaterialPathContext value={path}>
      {props.message.role === "user" ? (
        <UserMessageView {...props} onJumpToBlock={jump} />
      ) : (
        <AssistantMessageView {...props} onJumpToBlock={jump} />
      )}
    </MessageMaterialPathContext>
  );
});
ChatMessageView.displayName = "ChatMessageView";
