import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { hasAnswerQuote } from "#web/shared/chat/messages/answer-quote.ts";
import { ChatMarkdown } from "#web/shared/chat/messages/markdown.tsx";
import { ChatStepsBlock } from "#web/shared/chat/messages/steps.tsx";
import { rangeToTeX } from "#web/shared/chat/selection/quote-range.ts";

import markdownLinks from "../../../support/chat-markdown-links.json";
import { renderWithApp } from "../../../support/render.tsx";

it("renders math in search result titles while preserving their navigation", () => {
  const onJumpToBlock = vi.fn();
  const href = "/calculus/quiz_limits#sec:quiz_limits:power-exp";
  const view = renderWithApp(
    <ChatStepsBlock
      isBackgroundResponse={false}
      isCheckingBrowser={false}
      isRunningSteps
      onJumpToBlock={onJumpToBlock}
      steps={[
        {
          kind: "search",
          state: "done",
          q: "пределы",
          res: [String.raw`Показательно-степенные пределы вида $1^\infty$`],
          links: [href],
        },
      ]}
    />,
  );
  const link = screen.getByRole("link");
  expect(link.querySelector(":scope .math-inline .katex")).not.toBeNull();
  expect(view.container.querySelector(".katex-error")).toBeNull();
  expect(link).toHaveAttribute("href", href);
  fireEvent.click(link);
  expect(onJumpToBlock).toHaveBeenCalledExactlyOnceWith(href);
});

it("renders standard TeX math and leaves only the intended citation clickable", () => {
  const view = renderWithApp(
    <ChatMarkdown
      isStreaming={false}
      onJumpToBlock={vi.fn()}
      text={String.raw`Для \(f(x)>0\): \[f(x)^{g(x)}=e^{g(x)\ln f(x)}.\] См. [памятку](/calculus/quiz_limits).`}
    />,
  );
  expect(view.container.querySelectorAll(":scope .math-inline .katex")).toHaveLength(1);
  expect(view.container.querySelectorAll(":scope .math-display .katex")).toHaveLength(1);
  expect(view.container.querySelector(".katex-error")).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "памятку" })).toHaveAttribute(
    "href",
    "/calculus/quiz_limits",
  );
});

it("links a citation of a note outside the course catalog", () => {
  const href = "/extra/vvpi/04_dec16_seminar#rem:lec04:design-cost";
  const onJumpToBlock = vi.fn();
  renderWithApp(
    <ChatMarkdown
      isStreaming={false}
      onJumpToBlock={onJumpToBlock}
      text={`См. [цену ошибки проектирования](${href}).`}
    />,
  );
  const link = screen.getByRole("link", { name: "цену ошибки проектирования" });
  expect(link).toHaveAttribute("href", href);
  fireEvent.click(link);
  expect(onJumpToBlock).toHaveBeenCalledExactlyOnceWith(href);
});

it.each([false, true])("renders the saved WolframAlpha link (streaming: %s)", (isStreaming) => {
  const href = "https://www.wolframalpha.com/input?i=plot+x%5E2%2C+2x-1";
  const label = "обычный график параболы и касательной";
  const onJumpToBlock = vi.fn();
  renderWithApp(
    <ChatMarkdown
      isStreaming={isStreaming}
      onJumpToBlock={onJumpToBlock}
      text={`Вот [${label}](${href}). Там изображены $y=x^2$ и $y=2x-1$; они касаются в точке $(1;1)$.`}
    />,
  );
  const link = screen.getByRole("link", { name: label });
  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noreferrer");
  fireEvent.click(link);
  expect(onJumpToBlock).not.toHaveBeenCalled();
});

it("keeps parentheses in web URLs and only links HTTP and HTTPS destinations", () => {
  const href = "http://example.test/graph_(parabola)";
  const { container } = renderWithApp(
    <ChatMarkdown
      isStreaming={false}
      onJumpToBlock={vi.fn()}
      text={`[График](${href}). [Другой протокол](file:///graph) [Без протокола](//example.test/graph)`}
    />,
  );
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "График" })).toHaveAttribute("href", href);
  expect(container).toHaveTextContent("График. [Другой протокол]");
});

it("hides internal notes and excludes them from the material step count", () => {
  renderWithApp(
    <ChatStepsBlock
      isBackgroundResponse={false}
      isCheckingBrowser={false}
      isRunningSteps={false}
      onJumpToBlock={vi.fn()}
      steps={[
        { kind: "read", state: "done", target: "Подготовка к экзамену" },
        { kind: "note", state: "error", note: "Лимит инструментов" },
      ]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Подготовил ответ за 1 шаг" }));
  expect(screen.queryByText("Лимит инструментов")).not.toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});

it.each([
  ["running", "Ищу"],
  ["done", "Поиск"],
] as const)("shows a bare search query in the %s state", (state, prefix) => {
  renderWithApp(
    <ChatStepsBlock
      isBackgroundResponse={false}
      isCheckingBrowser={false}
      isRunningSteps
      onJumpToBlock={vi.fn()}
      steps={[{ kind: "search", state, q: "ряд Тейлора" }]}
    />,
  );
  const label = document.querySelector(".ai-step-label");
  expect(label?.textContent).toBe(`${prefix} ряд Тейлора`);
});

it("draws a Markdown table with math in its cells and column alignment", () => {
  renderWithApp(
    <ChatMarkdown
      isStreaming={false}
      onJumpToBlock={vi.fn()}
      text={"| Ряд | Сумма |\n|---|--:|\n| $\\sum q^n$ | $\\frac{1}{1-q}$ |"}
    />,
  );
  expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Ряд", "Сумма"]);
  const cells = screen.getAllByRole("cell");
  expect(cells).toHaveLength(2);
  expect(cells[0]?.querySelector(".katex")).not.toBeNull();
  expect(cells[1]).toHaveAttribute("data-align", "right");
});

it.each([false, true])(
  "keeps punctuation after inline math on the formula's line (streaming: %s)",
  (isStreaming) => {
    const view = renderWithApp(
      <ChatMarkdown
        isStreaming={isStreaming}
        onJumpToBlock={vi.fn()}
        text={String.raw`Пусть $k \in \mathbb{Z}$; тогда $a$, $b$ — числа и $c$ (вот).`}
      />,
    );
    const glued = [...view.container.querySelectorAll(".whitespace-nowrap")];
    expect(glued.map((node) => node.textContent.slice(-1))).toStrictEqual([";", ","]);
    expect(glued.every((node) => node.querySelector(".math-inline") !== null)).toBe(true);
    expect(view.container).toHaveTextContent("тогда");
    expect(view.container).toHaveTextContent("— числа и");
  },
);

it.each(markdownLinks)(
  "$name renders the link and its selection text",
  ({ answer, href, quote }) => {
    const { container } = renderWithApp(
      <ChatMarkdown isStreaming={false} onJumpToBlock={vi.fn()} text={answer} />,
    );
    const destinations = screen.queryAllByRole("link").map((link) => link.getAttribute("href"));
    const range = document.createRange();
    range.selectNodeContents(container);

    expect(destinations).toEqual(href === null ? [] : [href]);
    expect(rangeToTeX(range).includes(quote)).toBe(href !== null);
    expect(hasAnswerQuote(answer, quote)).toBe(href !== null);
  },
);
