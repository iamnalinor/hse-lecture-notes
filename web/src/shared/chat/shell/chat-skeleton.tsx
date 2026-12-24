import type { JSX, ReactNode } from "react";

const lines = (count: number) =>
  Array.from({ length: count }, (_, index) => (
    <span className="ai-sk-block ai-sk-line" key={index} />
  ));

const Skeleton = ({ children }: { readonly children: ReactNode }) => (
  <div aria-busy="true" className="ai-sk" role="status">
    <span className="sr-only">Загружаю чат</span>
    <div aria-hidden="true">{children}</div>
  </div>
);

/** The rhythm of a question and two answers: a thread is loading. */
export const ChatMessagesSkeleton = (): JSX.Element => (
  <Skeleton>
    <div className="ai-sk-user">
      <span className="ai-sk-block ai-sk-bubble" />
    </div>
    <div className="ai-sk-text">{lines(4)}</div>
    <div className="ai-sk-text">{lines(3)}</div>
  </Skeleton>
);

/** The screen of a new chat (`ChatEmptyView`): the title, the hint of a document, suggestions, the agent link. */
export const NewChatSkeleton = ({
  hasHint = false,
}: {
  readonly hasHint?: boolean;
}): JSX.Element => (
  <Skeleton>
    <div className="ai-sk-new">
      <span className="ai-sk-block ai-sk-title" />
      {hasHint && <div className="ai-sk-text ai-sk-hint">{lines(2)}</div>}
      <div className="ai-sk-sugg">
        {["a", "b", "c"].map((row) => (
          <div key={row}>{lines(2)}</div>
        ))}
      </div>
      <span className="ai-sk-block ai-sk-label" />
      <div className="ai-sk-field">
        <span className="ai-sk-block ai-sk-line" />
      </div>
    </div>
  </Skeleton>
);
