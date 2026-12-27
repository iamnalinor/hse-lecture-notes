import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ChatRefPreview } from "#web/shared/chat/messages/ref-preview.tsx";

it("keeps the citation preview open when the pointer moves onto the card", () => {
  vi.useFakeTimers();
  const panel = document.createElement("div");
  document.body.append(panel);
  try {
    const link = document.createElement("a");
    link.dataset["ref"] = "theorem";
    panel.append(link);
    render(
      <>
        <section data-block-label="Теорема" id="theorem">
          <div data-block-body>
            <p>Формулировка</p>
          </div>
          <button type="button">Показать решение</button>
        </section>
        <ChatRefPreview onJumpToBlock={vi.fn()} panelElement={panel} />
      </>,
    );
    fireEvent.pointerOver(link, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const card = screen.getByRole("tooltip");
    expect(card).toHaveTextContent("Формулировка");
    expect(card).not.toHaveTextContent("Показать решение");
    fireEvent.pointerOut(link, { pointerType: "mouse" });
    fireEvent.pointerOver(card, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(card).toBeVisible();
    fireEvent.pointerOut(card, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.focusIn(link);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(link).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
    fireEvent.keyDown(link, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  } finally {
    panel.remove();
    vi.useRealTimers();
  }
});

it.each(["before observing", "after observing"])(
  "closes a preview when its source message is removed %s",
  async (timing) => {
    vi.useFakeTimers();
    const panel = document.createElement("div");
    document.body.append(panel);
    try {
      const link = document.createElement("a");
      link.dataset["ref"] = "theorem";
      panel.append(link);
      render(
        <>
          <section id="theorem">
            <p>Формулировка</p>
            <p>Доказательство</p>
          </section>
          <ChatRefPreview onJumpToBlock={vi.fn()} panelElement={panel} />
        </>,
      );
      fireEvent.focusIn(link);
      await act(async () => {
        vi.advanceTimersByTime(200);
        if (timing === "before observing") {
          link.remove();
        }
        await Promise.resolve();
      });
      expect(screen.queryByRole("tooltip") !== null).toBe(timing === "after observing");
      await act(async () => {
        link.remove();
        await Promise.resolve();
      });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(link).not.toHaveAttribute("aria-describedby");
    } finally {
      panel.remove();
      vi.useRealTimers();
    }
  },
);

it("fits the card into a low window", async () => {
  const root = document.documentElement;
  vi.spyOn(root, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(root, "clientWidth", "get").mockReturnValue(800);
  const panel = document.createElement("div");
  const link = document.createElement("a");
  link.dataset["ref"] = "theorem";
  link.getBoundingClientRect = () => new DOMRect(20, 60, 80, 20);
  panel.append(link);
  document.body.append(panel);
  try {
    render(
      <>
        <section data-block-label="Теорема" id="theorem">
          <p>Формулировка</p>
        </section>
        <ChatRefPreview onJumpToBlock={vi.fn()} panelElement={panel} />
      </>,
    );
    fireEvent.pointerOver(link, { pointerType: "mouse" });
    const card = await screen.findByRole("tooltip");
    // 200 px of the window, less the anchor's bottom at 80, the gap of 8 and the margin of 12.
    await waitFor(() => {
      expect(card).toHaveStyle({ maxHeight: "100px" });
    });
  } finally {
    panel.remove();
    vi.restoreAllMocks();
  }
});
