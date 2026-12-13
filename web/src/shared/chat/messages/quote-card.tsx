import type { JSX } from "react";

import type { ChatQuote } from "#web/domain/chat/model.ts";

import { OverflowFade } from "#web/shared/ui/overflow-fade.tsx";

import { CloseIcon, QuoteIcon } from "../icons.tsx";
import { InlineTeX } from "./markdown.tsx";

/** The argument of the group that opens at `open` (a `{`), braces balanced, and the index after it. */
const group = (
  tex: string,
  open: number,
): null | { readonly arg: string; readonly end: number } => {
  let depth = 0;
  for (let i = open; i < tex.length; i++) {
    if (tex[i] === "{") {
      depth++;
    } else if (tex[i] === "}" && --depth === 0) {
      return { arg: tex.slice(open + 1, i), end: i + 1 };
    }
  }
  return null;
};

/**
A display formula reaches a quote as inline `$…$` (selection/ask-button.tsx), and KaTeX allows `\tag`
only in display mode: it showed the whole formula's source in red. The number stays beside the
formula as `(11.41)`; a label may hold braces, as in `\tag{\mathrm{A}}`. Quotes already stored in old threads are mended the same way.
*/
const untagged = (tex: string): string => {
  let out = "";
  let rest = tex;
  for (let at = rest.indexOf(String.raw`\tag`); at !== -1; at = rest.indexOf(String.raw`\tag`)) {
    const isStarred = rest[at + 4] === "*";
    const open = at + (isStarred ? 5 : 4);
    const tag = rest[open] === "{" ? group(rest, open) : null;
    if (tag === null) {
      out += rest.slice(0, open);
      rest = rest.slice(open);
      continue;
    }
    out +=
      rest.slice(0, at) +
      (isStarred ? String.raw`\qquad ${tag.arg}` : String.raw`\qquad(${tag.arg})`);
    rest = rest.slice(tag.end);
  }
  return out + rest;
};

type Props = {
  readonly onClick?: (() => void) | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly quote: ChatQuote;
};

/** Exact `.ai-quote` card from prototype.html (used in user messages, composer, and limit plates). */
export const ChatQuoteCard = ({ onClick, onRemove, quote }: Props): JSX.Element => {
  const source = (
    <>
      <QuoteIcon />
      <b>{quote.label}</b>
    </>
  );
  return (
    <div className="ai-quote" data-jumpable={onClick !== undefined || undefined}>
      {onClick === undefined ? (
        <span className="ai-quote-src">{source}</span>
      ) : (
        <button
          className="ai-quote-src ai-quote-jump"
          onClick={onClick}
          title="Показать в конспекте"
          type="button"
        >
          {source}
        </button>
      )}
      <OverflowFade className="ai-quote-txt" lines={onRemove === undefined ? 3 : 2}>
        <InlineTeX text={untagged(quote.tex)} />
      </OverflowFade>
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
    </div>
  );
};
