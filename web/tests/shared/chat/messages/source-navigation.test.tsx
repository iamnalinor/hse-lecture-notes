import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { ChatMarkdown, MessageMaterialPathContext } from "#web/shared/chat/messages/markdown.tsx";
import { ChatStepsBlock } from "#web/shared/chat/messages/steps.tsx";

const material = "/algebra/theory";
const source = `${material}#def:zero`;

it("renders emphasized legal citations as links in saved chat answers", () => {
  const path = "/legal/popatkus";
  render(
    <MemoryRouter initialEntries={[path]}>
      <MessageMaterialPathContext value={path}>
        <ChatMarkdown
          isStreaming={false}
          onJumpToBlock={vi.fn()}
          text={
            "В [п. 157](#p_157) перечислены исключения.\n\n" +
            "- **[П. 72](#p_72)** — повторная сдача.\n" +
            "- **[П. 102](#p_102)** — зачет внешней оценки.\n" +
            "- **[П. 112](#p_112)** — повторная защита."
          }
        />
      </MessageMaterialPathContext>
    </MemoryRouter>,
  );
  expect(screen.getAllByRole("link")).toHaveLength(4);
  for (const number of [72, 102, 112]) {
    const citation = screen.getByRole("link", { name: `П. ${number}` });
    expect(citation).toHaveAttribute("href", `/legal/popatkus#p_${number}`);
    expect(citation.closest("strong")).not.toBeNull();
  }
});

it.each(["/", "/pr-45/"])("uses the active site's %s base for every source link", (base) => {
  const jump = vi.fn();
  render(
    <MemoryRouter basename={base} initialEntries={[`${base}algebra/theory/`]}>
      <MessageMaterialPathContext value={material}>
        <ChatMarkdown
          isStreaming={false}
          onJumpToBlock={jump}
          text={`[Определение](#def:zero) [Источник](${source}) [Другая лекция](/algebra/lesson#def:zero)`}
        />
        <ChatStepsBlock
          isBackgroundResponse={false}
          isCheckingBrowser={false}
          isRunningSteps={false}
          onJumpToBlock={jump}
          steps={[{ kind: "search", state: "done", res: ["Найденный источник"], links: [source] }]}
        />
      </MessageMaterialPathContext>
    </MemoryRouter>,
  );
  const links = ["Определение", "Источник", "Найденный источник"].map((name) =>
    screen.getByRole("link", { name }),
  );
  for (const link of links) {
    expect(link).toHaveAttribute("href", `${base}algebra/theory#def:zero`);
    expect(link).toHaveAttribute("data-ref", "def:zero");
  }
  const other = screen.getByRole("link", { name: "Другая лекция" });
  expect(other).toHaveAttribute("href", `${base}algebra/lesson#def:zero`);
  expect(other).not.toHaveAttribute("data-ref");
  for (const link of links) {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      expect(fireEvent.click(link, modifier)).toBe(true);
    }
  }
  expect(jump).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Найденный источник" }));
  expect(jump).toHaveBeenCalledExactlyOnceWith(source);
});
