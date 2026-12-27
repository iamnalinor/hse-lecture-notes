import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SelectionAskButton } from "#web/shared/chat/selection/ask-button.tsx";

const { chatState, docContext, openWithQuote } = vi.hoisted(() => ({
  chatState: { isOpen: true },
  docContext: { course: "", docId: "" },
  openWithQuote: vi.fn(),
}));
vi.mock("#web/shared/chat/session/context.tsx", () => ({
  useChat: () => ({
    activeThreadId: "t",
    docContext,
    isConfigured: true,
    isOpen: chatState.isOpen,
    openWithQuote,
    quote: null,
  }),
}));

afterEach(() => {
  chatState.isOpen = true;
  docContext.course = "";
  docContext.docId = "";
  globalThis.getSelection()?.removeAllRanges();
});

it("does not mount a quote action when selecting agent steps on a lecture page", async () => {
  docContext.docId = "lecture";
  render(
    <>
      <div className="ai-steps">
        <span>Ищу</span>
      </div>
      <SelectionAskButton />
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Ищу"));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  fireEvent.mouseUp(document);
  await act(() => new Promise((resolve) => globalThis.setTimeout(resolve, 0)));
  expect(document.querySelector(".ai-sel-btn")).toBeNull();
});

const lemmaTree = () => (
  <>
    <div className="prose-notes" data-block-label="Лемма 1" id="lemma">
      <p>Выделено до загрузки чата</p>
    </div>
    <SelectionAskButton />
  </>
);

it("offers the quote action for a selection made before the chat was ready", async () => {
  // Closed chat, unknown page: nothing can be quoted, so no selection listener exists yet.
  chatState.isOpen = false;
  const { rerender } = render(lemmaTree());
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Выделено до загрузки чата"));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  // Let the selection's own `selectionchange` pass while the action is inactive.
  await act(() => new Promise((resolve) => globalThis.setTimeout(resolve, 0)));
  expect(document.querySelector(".ai-sel-btn")).toBeNull();
  docContext.docId = "lecture";
  // The document becomes known with the selection already there: no selection event follows.
  rerender(lemmaTree());
  expect(
    screen.getByRole("button", { name: "Спросить в чате, процитировав выделенное" }),
  ).toBeVisible();
});

it.each(["mousedown", "selectionchange"])(
  "removes the positioned quote action immediately on %s on a lecture page",
  async (event) => {
    docContext.docId = "lecture";
    render(
      <>
        <div data-answer-id="answer">
          <div className="ai-answer">
            <p>Выделенный ответ</p>
          </div>
        </div>
        <SelectionAskButton />
      </>,
    );
    const paragraph = screen.getByText("Выделенный ответ");
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    Object.defineProperty(range, "getClientRects", {
      value: () => [new DOMRect(100, 80, 120, 20)],
    });
    globalThis.getSelection()?.addRange(range);
    fireEvent.mouseUp(document);
    const reply = await screen.findByRole("button", { name: "Ответить, процитировав выделенное" });
    expect(reply).toHaveStyle({ left: "220px", top: "108px" });
    fireEvent(paragraph, new Event(event, { bubbles: true }));
    expect(document.querySelector(".ai-sel-btn")).toBeNull();
  },
);

it.each([
  { course: "", docId: "" },
  { course: "programs", docId: "algebra" },
])("quotes a saved assistant answer on /$course/$docId", async (page) => {
  Object.assign(docContext, page);
  render(
    <>
      <div data-answer-id="answer">
        <div className="ai-answer">
          <p>
            Это <strong>другая операция</strong> с матрицей
          </p>
        </div>
      </div>
      <SelectionAskButton />
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("другая операция"));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  const selection = globalThis.getSelection();
  if (selection === null) {
    throw new Error("missing selection");
  }
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent.mouseUp(document);
  const reply = await screen.findByRole("button", { name: "Ответить, процитировав выделенное" });
  expect(reply).toHaveTextContent("Ответить");
  expect(reply.querySelector("svg")).toBeNull();
  fireEvent.click(reply);
  expect(openWithQuote).toHaveBeenCalledWith({
    label: "Ответ ассистента",
    messageId: "answer",
    tex: "другая операция",
  });
});

it("keeps the number of a quoted equation in its label, outside the selected TeX", async () => {
  docContext.docId = "lecture";
  render(
    <div className="prose-notes">
      <div data-number="11.6" id="eq:lec11:z-zbar">
        <span className="math-display">
          <span>z z̄ = x² + y²</span>
        </span>
      </div>
      <SelectionAskButton />
    </div>,
  );
  const range = document.createRange();
  const formula = screen.getByText("z z̄ = x² + y²");
  formula.closest("[data-number]")?.classList.add("nb-eq");
  const annotation = document.createElement("annotation");
  annotation.textContent = String.raw`z \bar z = x^2 + y^2, \tag{11.6}`;
  formula.parentElement?.append(annotation);
  range.selectNodeContents(formula);
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  fireEvent.mouseUp(document);
  fireEvent.click(
    await screen.findByRole("button", { name: "Спросить в чате, процитировав выделенное" }),
  );
  expect(openWithQuote).toHaveBeenLastCalledWith({
    blockId: "eq:lec11:z-zbar",
    label: "Формула (11.6)",
    tex: String.raw`$z \bar z = x^2 + y^2,$`,
  });
});

it("does not offer to attach text from a preview of a different document", async () => {
  docContext.docId = "lecture";
  render(
    <>
      <div className="prose-notes" data-preview-doc-id="other">
        <p>Текст из другой лекции</p>
      </div>
      <SelectionAskButton />
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Текст из другой лекции"));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  fireEvent.mouseUp(document);
  await waitForPlacement();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it.each([
  ["mousedown", "mouseup"],
  ["pointerdown", "pointerup"],
  ["touchstart", "touchend"],
  ["keydown", "keyup"],
])("waits for %s to finish before showing the reply pill", (start, end) => {
  vi.useFakeTimers();
  try {
    render(
      <>
        <div data-answer-id="answer">
          <div className="ai-answer">
            <p>Выделенный ответ</p>
          </div>
        </div>
        <SelectionAskButton />
      </>,
    );
    const range = document.createRange();
    range.selectNodeContents(screen.getByText("Выделенный ответ"));
    Object.defineProperty(range, "getClientRects", {
      value: () => [new DOMRect(100, 80, 120, 20)],
    });
    fireEvent(document, new Event(start, { bubbles: true }));
    const selection = globalThis.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    fireEvent(document, new Event(end, { bubbles: true }));
    act(() => {
      vi.runAllTimers();
    });
    expect(screen.getByRole("button")).toBeEnabled();
    fireEvent(document, new Event(start, { bubbles: true }));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it.each(["ai-answer", "prose-notes"])(
  "selects a whole %s paragraph on a triple click across math",
  (className) => {
    render(
      <>
        <div data-answer-id="answer">
          <div className={className}>
            <p>
              До <span className="math-inline">x</span> после.
            </p>
          </div>
        </div>
        <SelectionAskButton />
      </>,
    );
    const math = screen.getByText("x");
    const range = document.createRange();
    range.selectNodeContents(math);
    const selection = globalThis.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseDown(math, { detail: 3, button: 0 });
    expect(selection?.toString()).toBe("До x после.");
  },
);

/** Selects the answer text with the given rects (mutable: a scroll moves them) and waits for the action. */
const selectAnswer = async (rects: { current: readonly DOMRect[] }): Promise<void> => {
  render(
    <>
      <div data-answer-id="answer">
        <div className="ai-answer">
          <p>Выделенный ответ</p>
        </div>
      </div>
      <SelectionAskButton />
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Выделенный ответ"));
  Object.defineProperty(range, "getClientRects", { value: () => rects.current });
  const selection = globalThis.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent.mouseUp(document);
  await waitForPlacement();
};

// `selectionchange` and `scroll` place the action again 180 ms after the last change.
const waitForPlacement = async () =>
  await act(() => new Promise((resolve) => globalThis.setTimeout(resolve, 300)));

/* After a scroll the action is placed again; a selection scrolled out of the window used to pin it to the top edge. */
it.each([
  ["above the window", new DOMRect(100, -400, 120, 20)],
  ["below the window", new DOMRect(100, 5000, 120, 20)],
  ["past the right edge", new DOMRect(5000, 80, 120, 20)],
])("hides the quote action once the selection is scrolled %s", async (_where, offScreen) => {
  const rects = { current: [new DOMRect(100, 80, 120, 20)] as readonly DOMRect[] };
  await selectAnswer(rects);
  expect(document.querySelector(".ai-sel-btn")).not.toBeNull();

  rects.current = [offScreen];
  fireEvent.scroll(document);
  await waitForPlacement();
  expect(document.querySelector(".ai-sel-btn")).toBeNull();
});

it("anchors the action to the visible part of a selection that runs past both edges", async () => {
  const visible = new DOMRect(100, 300, 120, 20);
  await selectAnswer({
    current: [new DOMRect(100, -400, 120, 20), visible, new DOMRect(100, 5000, 120, 20)],
  });
  const pill = document.querySelector<HTMLElement>(".ai-sel-btn");
  expect(pill?.style.top).toBe(`${visible.bottom + 8}px`);
});

it.each([
  [
    '<p><span id="eq:trig" class="nb-eq" data-number="11.17"><span>z = r(cos φ + i sin φ)</span></span></p>',
    "z = r(cos φ + i sin φ)",
    { blockId: "eq:trig", label: "Формула (11.17)" },
  ],
  [
    '<section id="sec_27"><h5>a) Pre-requisites</h5></section>',
    "a) Pre-requisites",
    { blockId: "sec_27", label: "a) Pre-requisites" },
  ],
  ["<p>Текст без заголовка</p>", "Текст без заголовка", { label: "Цитата" }],
])("names the quote's source from the document markup", async (html, text, source) => {
  docContext.docId = "lecture";
  // Fragment markup from the build, as the reader inserts it.
  const page = document.createElement("div");
  page.className = "prose-notes";
  page.innerHTML = html;
  document.body.append(page);
  render(<SelectionAskButton />);
  const range = document.createRange();
  range.selectNodeContents(screen.getByText(text));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  fireEvent.mouseUp(document);
  fireEvent.click(
    await screen.findByRole("button", { name: "Спросить в чате, процитировав выделенное" }),
  );
  expect(openWithQuote).toHaveBeenLastCalledWith(expect.objectContaining(source));
  page.remove();
});

it("explains why a selection that is too long cannot be quoted", async () => {
  docContext.docId = "lecture";
  const text = "длинный абзац ".repeat(300).trim();
  render(
    <>
      <div className="prose-notes">
        <p>{text}</p>
      </div>
      <SelectionAskButton />
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText(text));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  globalThis.getSelection()?.addRange(range);
  fireEvent.mouseUp(document);
  expect(await screen.findByRole("status")).toHaveTextContent("выдели фрагмент короче");
  expect(screen.queryByRole("button")).toBeNull();
});
