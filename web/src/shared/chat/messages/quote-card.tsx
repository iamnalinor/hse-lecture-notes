import type { JSX } from "react";

import type { ChatQuote } from "#web/domain/chat/model.ts";

import { CloseIcon, QuoteIcon } from "../icons.tsx";
import { InlineTeX } from "./markdown.tsx";

/**
A display formula reaches a quote as inline `$…$` (selection/ask-button.tsx), and KaTeX allows `\tag`
only in display mode: it showed the whole formula's source in red. The number stays beside the
formula as `(11.41)`. Quotes already stored in old threads are mended the same way.
*/
const untagged = (tex: string): string =>
  tex.replaceAll(/\\tag(\*?)\{([^{}]*)\}/gu, (_tag, star: string, label: string) =>
    star === "" ? String.raw`\qquad(${label})` : String.raw`\qquad ${label}`,
  );

type Props = {
  readonly onClick?: (() => void) | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly quote: ChatQuote;
};

/** Exact `.ai-quote` card from prototype.html (used in user messages, composer, and limit plates). */
export const ChatQuoteCard = ({ onClick, onRemove, quote }: Props): JSX.Element => {
  const inner = (
    <>
      <span className="ai-quote-src">
        <QuoteIcon />
        <b>{quote.label}</b>
      </span>
      <span className="ai-quote-txt">
        <InlineTeX text={untagged(quote.tex)} />
      </span>
      {onRemove !== undefined && (
        <button
          aria-label="Убрать цитату"
          className="ai-icon-btn ai-x"
          onClick={onRemove}
          type="button"
        >
          <CloseIcon />
        </button>
      )}
    </>
  );

  if (onClick !== undefined) {
    return (
      <button className="ai-quote" onClick={onClick} title="Показать в конспекте" type="button">
        {inner}
      </button>
    );
  }

  return <div className="ai-quote">{inner}</div>;
};
