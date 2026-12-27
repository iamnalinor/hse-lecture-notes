import { type JSX, useMemo, useRef } from "react";
import { useLocation } from "react-router";

import { canQuotePage, threadDisplayTitle } from "#web/domain/chat/model.ts";
import { getChatSuggestions } from "#web/domain/chat/suggestion-pools.ts";
import { currentMarkdownUrl } from "#web/domain/paths.ts";
import { RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { OverflowFade } from "#web/shared/ui/overflow-fade.tsx";
import { Text } from "#web/shared/ui/skeleton.tsx";

import { useCopyFeedback } from "../copy-feedback.tsx";
import {
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  HistoryIcon,
  NewChatIcon,
  SparklesIcon,
  TelegramIcon,
} from "../icons.tsx";
import { useChat } from "../session/context.tsx";
import { useHistoryDismiss } from "./use-history-dismiss.ts";

type PanelHeaderProps = {
  readonly historyOpen: boolean;
  readonly onClose: () => void;
  readonly onToggleHistory: () => void;
};

const HistoryMenu = ({
  onToggleHistory,
}: Pick<PanelHeaderProps, "onToggleHistory">): JSX.Element => {
  const chat = useChat();
  return (
    <div
      aria-label="История чатов"
      className="ai-hist-menu ai-fade"
      onScroll={({ currentTarget }) => {
        const { scrollHeight, scrollTop, clientHeight } = currentTarget;
        if (
          chat.hasMore &&
          !chat.isLoadingMore &&
          chat.moreError === null &&
          scrollHeight - scrollTop - clientHeight <= 48
        ) {
          void chat.loadMore();
        }
      }}
      role="group"
    >
      {chat.threads.map((thread) => (
        <button
          className={thread.id === chat.activeThreadId ? "ai-hist-item is-on" : "ai-hist-item"}
          key={thread.id}
          onClick={() => {
            chat.selectThread(thread.id);
            onToggleHistory();
          }}
          type="button"
        >
          <OverflowFade>
            {threadDisplayTitle(thread, chat.isStreaming && thread.id === chat.activeThreadId)}
          </OverflowFade>
        </button>
      ))}
      {chat.hasMore && !chat.isLoadingMore && chat.moreError === null && (
        <button
          className="ai-hist-item ai-hist-more"
          onClick={() => {
            void chat.loadMore();
          }}
          type="button"
        >
          Показать еще
        </button>
      )}
      {chat.isLoadingMore && (
        <div aria-label="Загружаем чаты" className="px-3 py-2" role="status">
          <Text type="text-subhead/loose" widths={["w-4/5", "w-3/5", "w-[70%]"]} />
        </div>
      )}
      {chat.moreError !== null && (
        <>
          <button
            className="ai-hist-item ai-hist-retry"
            onClick={() => {
              void chat.loadMore();
            }}
            type="button"
          >
            <RotateCwIcon />
            Повторить загрузку
          </button>
          <p className="ai-error-detail px-3 pb-2 wrap-anywhere" role="status">
            {chat.moreError}
          </p>
        </>
      )}
    </div>
  );
};

const LoginButton = () => {
  const chat = useChat();
  const icon = chat.telegramLoadFailed ? <RotateCwIcon /> : <TelegramIcon />;
  return (
    <button
      aria-busy={chat.isLoginBusy}
      className="ai-text-btn"
      disabled={chat.isLoginBusy}
      onClick={() => {
        void chat.login();
      }}
      type="button"
    >
      {chat.isLoginBusy ? <span className="ai-spin" /> : icon}
      {chat.telegramLoadFailed ? "Повторить загрузку Telegram" : "Войти"}
    </button>
  );
};

export const ChatPanelHeader = ({
  historyOpen,
  onClose,
  onToggleHistory,
}: PanelHeaderProps): JSX.Element => {
  const chat = useChat();
  const activeThread = chat.threads.find((t) => t.id === chat.activeThreadId);
  const title = threadDisplayTitle(activeThread, chat.isStreaming);
  const headerRef = useHistoryDismiss(historyOpen, onToggleHistory);
  // A thread that is loading or failed has no messages, but the reader must be able to leave it.
  const canLeaveThread =
    chat.messages.length > 0 ||
    chat.isThreadFailed ||
    (chat.isThreadLoading && activeThread !== undefined);
  return (
    <div className="ai-top" ref={headerRef}>
      <div className="ai-title">
        <SparklesIcon />
        <OverflowFade title={title}>{title}</OverflowFade>
      </div>
      {chat.user === null && <LoginButton />}
      <button
        aria-label="Новый чат"
        className="ai-icon-btn"
        hidden={!canLeaveThread}
        onClick={() => {
          chat.newChat();
          if (historyOpen) {
            onToggleHistory();
          }
        }}
        title="Новый чат"
        type="button"
      >
        <NewChatIcon />
      </button>
      {chat.threads.length > 0 && (
        <button
          aria-expanded={historyOpen}
          aria-label="История чатов"
          className="ai-icon-btn"
          data-history-trigger
          onClick={onToggleHistory}
          title="История чатов"
          type="button"
        >
          <HistoryIcon />
        </button>
      )}
      <button
        aria-label="Закрыть чат"
        className="ai-icon-btn"
        onClick={onClose}
        title="Закрыть (Esc)"
        type="button"
      >
        <CloseIcon />
      </button>
      {historyOpen && chat.threads.length > 0 && <HistoryMenu onToggleHistory={onToggleHistory} />}
    </div>
  );
};

export const ChatEmptyView = (): JSX.Element => {
  const { block, docContext, draft, quote, send } = useChat();
  const { course, docId } = docContext;
  const suggestions = useMemo(() => getChatSuggestions({ course, docId }), [course, docId]);
  let title = "Чат по конспектам";
  if (docContext.docId !== "") {
    title = "Вопрос по материалу";
  } else if (docContext.course !== "") {
    title = "Вопрос по курсу";
  }

  return (
    <div className="ai-empty ai-enter">
      <h2>{title}</h2>
      {canQuotePage(docContext) && (
        <p>Выдели текст в материале, чтобы спросить о нём: он попадет в чат цитатой.</p>
      )}
      {/* A suggestion is sent in place of what is in the composer, so it is offered only while that is empty. */}
      {quote === null && draft === "" && (
        <div className="ai-sugg">
          {suggestions.map((prompt) => (
            <button
              disabled={block !== null}
              key={prompt}
              onClick={() => {
                void send(prompt);
                // The button goes away with the empty view: keep typing in the composer, as after opening.
                globalThis.requestAnimationFrame(() => {
                  document
                    .querySelector<HTMLTextAreaElement>("#ai-input")
                    ?.focus({ preventScroll: true });
                });
              }}
              type="button"
            >
              {prompt}
              <ArrowRightIcon />
            </button>
          ))}
        </div>
      )}
      <AgentLinkCard />
    </div>
  );
};

const AgentLinkCard = (): JSX.Element => {
  const { pathname } = useLocation();
  const url = currentMarkdownUrl(globalThis.location.origin, import.meta.env.BASE_URL, pathname);
  const linkRef = useRef<HTMLSpanElement>(null);
  const { copyText, isCopied } = useCopyFeedback(url, "Ссылка для агента");

  return (
    <section className="ai-agent">
      <span className="ai-agent-label" id="ai-agent-label">
        Ссылка для ChatGPT, Claude и других агентов
      </span>
      <div aria-labelledby="ai-agent-label" className="ai-agent-field" role="group">
        {/* The feedback takes the address's place: a tip over the button would be cut by the field. */}
        <span className={isCopied ? "ai-agent-url is-done" : "ai-agent-url"} ref={linkRef}>
          <OverflowFade title={url}>{isCopied ? "Скопировано" : url}</OverflowFade>
        </span>
        <button
          aria-label={isCopied ? "Ссылка скопирована" : "Копировать ссылку"}
          className="ai-agent-copy"
          onClick={() => {
            void copyText(linkRef.current);
          }}
          title="Копировать ссылку"
          type="button"
        >
          <span className={isCopied ? "ai-copy is-done" : "ai-copy"}>
            <span className="ai-ico-swap">
              <CopyIcon />
              <CheckIcon />
            </span>
          </span>
        </button>
      </div>
    </section>
  );
};
