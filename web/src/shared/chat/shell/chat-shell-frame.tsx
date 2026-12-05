import type { ReactNode, Ref } from "react";

import { CloseIcon, SparklesIcon } from "../icons.tsx";
import { ChatMessagesSkeleton } from "./chat-skeleton.tsx";

type Props = {
  readonly children?: ReactNode;
  readonly onClose?: () => void;
  readonly panelRef?: Ref<HTMLElement>;
};

/** The same frame is rendered at build time and by the loading chat. */
export const ChatShellFrame = ({ children, onClose, panelRef }: Props) => (
  <aside
    aria-busy={children === undefined}
    aria-label="Чат с ИИ"
    className="ai-panel ai-panel-shell"
    id="ai-panel"
    ref={panelRef}
    tabIndex={-1}
  >
    <div className="ai-top">
      <div className="ai-title">
        <SparklesIcon />
        <span>Чат</span>
      </div>
      <button
        aria-label="Закрыть чат"
        className="ai-icon-btn"
        onClick={onClose}
        title="Закрыть (Esc)"
        type="button"
      >
        <CloseIcon />
      </button>
    </div>
    <div className="ai-scroll">{children ?? <ChatMessagesSkeleton />}</div>
    <div className="ai-bottom">
      <div aria-hidden="true" className="ai-composer ai-sk-composer" />
    </div>
  </aside>
);
