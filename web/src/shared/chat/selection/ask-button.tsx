import { type JSX, useEffect, useState } from "react";

import { canQuotePage, type ChatQuote } from "#web/domain/chat/model.ts";

import { SparklesIcon } from "../icons.tsx";
import { useChat } from "../session/context.tsx";
import { watchSelectionEnd } from "./events.ts";
import { selectParagraphOnTripleClick } from "./paragraph.ts";
import { expandToMath, nodeToElement, rangeToTeX } from "./quote-range.ts";

const readLabelledSource = (
  el: Element | null,
): null | { readonly blockId?: string; readonly label: string } => {
  const labelled = el?.closest<HTMLElement>("[data-block-label]");
  const blockLabel = labelled?.dataset["blockLabel"] ?? "";
  if (labelled === null || labelled === undefined || blockLabel === "") {
    return null;
  }
  return labelled.id === "" ? { label: blockLabel } : { blockId: labelled.id, label: blockLabel };
};

/** A numbered display formula outside any block: "Формула (11.17)" and its anchor. */
const readEquationSource = (
  el: Element | null,
): null | { readonly blockId?: string; readonly label: string } => {
  const equation = el?.closest<HTMLElement>(".nb-eq[data-number]");
  const number = equation?.dataset["number"] ?? "";
  if (equation === null || equation === undefined || number === "") {
    return null;
  }
  const label = `Формула (${number})`;
  return equation.id === "" ? { label } : { blockId: equation.id, label };
};

/** The nearest section's heading, or "Цитата" when there is none. */
const readSectionSource = (
  el: Element | null,
): { readonly blockId?: string; readonly label: string } => {
  const sec = el?.closest<HTMLElement>("section[id], [id]");
  const rawHeading =
    sec?.querySelector("h2, h3, h4, h5, h6, b.font-semibold")?.textContent.trim() ?? "";
  const heading = rawHeading.replaceAll(/\s+/g, " ").replace(/^([\d.]+)([^\s.\d])/, "$1 $2");
  const label = heading === "" ? "Цитата" : heading;
  const secId = sec?.id ?? "";
  return secId === "" ? { label } : { blockId: secId, label };
};

const sourceOfRange = (range: Range): { readonly blockId?: string; readonly label: string } => {
  const el = nodeToElement(range.startContainer);
  return readLabelledSource(el) ?? readEquationSource(el) ?? readSectionSource(el);
};

/** A longer quote would crowd the question out of the request. */
const MAX_QUOTE_CHARS = 3500;

type FloatingPill = {
  readonly left: number;
  readonly translate: string;
  readonly quote: ChatQuote;
  readonly range: Range;
  readonly top: number;
};

const getSelectionRange = (): null | Range => {
  const sel = globalThis.window.getSelection();
  if (sel === null || sel.isCollapsed || sel.rangeCount === 0) {
    return null;
  }
  const range = sel.getRangeAt(0);
  return range.toString().trim().length >= 2 ? range : null;
};

/**
The lines of the selection inside the window. A selection scrolled out of it gets no action, and one that
runs past an edge is anchored to what is visible: clamped to the window, it would hang at an edge.
*/
const onScreen = (rects: readonly DOMRect[]): readonly DOMRect[] =>
  rects.filter(
    (rect) =>
      rect.bottom > 0 &&
      rect.top < globalThis.window.innerHeight &&
      rect.right > 0 &&
      rect.left < globalThis.window.innerWidth,
  );

/** The right edge the action must not cross: the window, or the open chat panel beside the notes. */
const rightLimit = (isInChat: boolean, isMobile: boolean): number => {
  const isChatOpen = document.documentElement.classList.contains("ai-open");
  const viewportW = globalThis.window.innerWidth;
  const edge =
    !isInChat && isChatOpen && !isMobile
      ? (document.querySelector("#ai-panel")?.getBoundingClientRect().left ?? viewportW)
      : viewportW;
  return edge - 8;
};

const computePillCoords = (
  allRects: readonly DOMRect[],
  isInChat: boolean,
): null | Pick<FloatingPill, "left" | "top" | "translate"> => {
  const rects = onScreen(allRects);
  const anchorRect = rects.at(-1);
  if (anchorRect === undefined) {
    return null;
  }
  const isMobile = globalThis.window.innerWidth <= 720;
  const maxRight = rightLimit(isInChat, isMobile);
  const anchor = anchorRect.right;
  // Translation percentages are relative to the rendered button, including its icon and text.
  const translate = `clamp(${8 - anchor}px, -50%, calc(${maxRight - anchor}px - 100%))`;
  let top = anchorRect.bottom + (isMobile ? 34 : 8);
  if (top + 36 > globalThis.window.innerHeight - 8 && rects[0] !== undefined) {
    top = rects[0].top - 40;
  }
  return {
    left: anchor + globalThis.window.scrollX,
    translate,
    top: Math.max(8, top) + globalThis.window.scrollY,
  };
};

const selectedAnswer = (container: Element, answer: Element) => {
  const messageId = answer.closest<HTMLElement>("[data-answer-id]")?.dataset["answerId"];
  return messageId === undefined || container.closest(".ai-code-head") !== null
    ? null
    : { messageId, label: "Ответ ассистента" };
};

const selectedSource = (range: Range, docId: string, canQuoteAnswer: boolean) => {
  const container = nodeToElement(range.commonAncestorContainer);
  if (container === null) {
    return null;
  }
  const answer = container.closest(".ai-answer");
  if (answer !== null) {
    return canQuoteAnswer ? selectedAnswer(container, answer) : null;
  }
  const previewDocId =
    container.closest<HTMLElement>("[data-preview-doc-id]")?.dataset["previewDocId"];
  return docId !== "" &&
    (previewDocId === undefined || previewDocId === docId) &&
    container.closest(".prose-notes") !== null
    ? sourceOfRange(range)
    : null;
};

const computeSelPill = (docId: string, canQuoteAnswer: boolean): FloatingPill | null => {
  const range = getSelectionRange();
  if (range === null) {
    return null;
  }
  const source = selectedSource(range, docId, canQuoteAnswer);
  if (source === null) {
    return null;
  }
  const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  const coords = computePillCoords(rects, "messageId" in source);
  if (coords === null) {
    return null;
  }
  const expanded = expandToMath(range);
  const tex = rangeToTeX(expanded);
  return tex.length < 2 ? null : { ...coords, quote: { ...source, tex }, range: expanded };
};

const highlightQuoteRange = (range: null | Range): void => {
  const cssApi = CSS as unknown as { highlights?: Map<string, unknown> };
  if (cssApi.highlights === undefined) {
    return;
  }
  if (range === null || typeof Highlight !== "function") {
    cssApi.highlights.delete("ai-quote");
    return;
  }
  cssApi.highlights.set("ai-quote", new Highlight(range));
};

const useSelectionUpdates = (
  {
    isActive,
    docId,
    canQuoteAnswer,
  }: {
    readonly isActive: boolean;
    readonly docId: string;
    readonly canQuoteAnswer: boolean;
  },
  setPill: (pill: FloatingPill | null) => void,
): void => {
  useEffect(() => {
    if (!isActive) {
      return;
    }
    // The chat chunk loads after the page is painted: a selection made meanwhile fired its
    // `selectionchange` before this listener existed, so pick it up now.
    setPill(computeSelPill(docId, canQuoteAnswer));
    return watchSelectionEnd(
      () => {
        if (globalThis.document.activeElement?.classList.contains("ai-sel-btn") !== true) {
          setPill(computeSelPill(docId, canQuoteAnswer));
        }
      },
      () => {
        setPill(null);
      },
    );
  }, [isActive, docId, canQuoteAnswer, setPill]);
};

/** Exact `.ai-sel-btn` floating button from prototype.html when selecting text in notes. */
export const SelectionAskButton = ({
  onOpenFromSelection,
}: {
  readonly onOpenFromSelection?: (target: HTMLElement | null) => void;
}): JSX.Element | null => {
  const chat = useChat();
  const [pill, setPill] = useState<FloatingPill | null>(null);
  const { docId } = chat.docContext;
  const canQuoteMaterial = canQuotePage(chat.docContext);
  const canQuoteAnswer = chat.isOpen && !chat.isThreadLoading && chat.activeThreadId !== null;
  const isActive = chat.isConfigured && (canQuoteMaterial || canQuoteAnswer);

  useSelectionUpdates({ isActive, docId, canQuoteAnswer }, setPill);

  useEffect(() => {
    document.addEventListener("mousedown", selectParagraphOnTripleClick, { capture: true });
    return () => {
      document.removeEventListener("mousedown", selectParagraphOnTripleClick, true);
      highlightQuoteRange(null);
    };
  }, []);

  useEffect(() => {
    if (!chat.isOpen || chat.quote === null) {
      highlightQuoteRange(null);
    }
  }, [chat.isOpen, chat.quote]);

  const isAllowed = pill?.quote.messageId === undefined ? canQuoteMaterial : canQuoteAnswer;
  if (!isActive || !isAllowed || pill === null) {
    return null;
  }

  return (
    <SelectionPill
      onSelect={(selected) => {
        if (!chat.isOpen) {
          const start = nodeToElement(selected.range.startContainer);
          onOpenFromSelection?.(
            start?.closest<HTMLElement>(
              "p, li, dt, dd, td, th, h1, h2, h3, h4, h5, h6, section, .prose-notes",
            ) ?? null,
          );
        }
        highlightQuoteRange(selected.range);
        chat.openWithQuote(selected.quote);
        setPill(null);
        globalThis.window.getSelection()?.removeAllRanges();
      }}
      pill={pill}
    />
  );
};

const SelectionPill = ({
  pill,
  onSelect,
}: {
  readonly pill: FloatingPill;
  readonly onSelect: (selected: FloatingPill) => void;
}): JSX.Element => {
  const isReplying = pill.quote.messageId !== undefined;
  const style = { left: `${pill.left}px`, top: `${pill.top}px`, translate: pill.translate };
  if (pill.quote.tex.length > MAX_QUOTE_CHARS) {
    return (
      <span className="ai-sel-btn ai-sel-note is-on" role="status" style={style}>
        Слишком длинная цитата, выдели фрагмент короче
      </span>
    );
  }
  return (
    <button
      aria-label={
        isReplying
          ? "Ответить, процитировав выделенное"
          : "Спросить в чате, процитировав выделенное"
      }
      className="ai-sel-btn is-on"
      onClick={() => {
        if (!pill.range.startContainer.isConnected) {
          return;
        }
        onSelect(pill);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      style={style}
      type="button"
    >
      {!isReplying && <SparklesIcon />}
      {isReplying ? "Ответить" : "Спросить в чате"}
    </button>
  );
};
