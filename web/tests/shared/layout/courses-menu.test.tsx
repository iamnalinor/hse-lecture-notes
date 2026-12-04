import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CoursesMenu } from "#web/shared/layout/courses-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("CoursesMenu", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the hover-opened menu open when keyboard focus moves into a menu link before close fires", () => {
    vi.useFakeTimers();
    renderWithApp(<CoursesMenu />, { route: "/" });
    const trigger = screen.getByRole("button", { name: "Курсы" });
    const wrapper = trigger.parentElement;
    expect(wrapper).not.toBeNull();
    if (wrapper === null) {
      return;
    }

    fireEvent.pointerEnter(wrapper, { pointerType: "mouse" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    trigger.focus();
    fireEvent.pointerLeave(wrapper, { pointerType: "mouse" });

    const firstLink = screen.getAllByRole("link")[0];
    expect(firstLink).toBeDefined();
    if (firstLink !== undefined) {
      fireEvent.focus(firstLink);
      firstLink.focus();
    }

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("does not steal focus on Escape when focus is outside the hover-opened menu", () => {
    renderWithApp(
      <div>
        <input aria-label="Поиск" />
        <CoursesMenu />
      </div>,
      { route: "/" },
    );
    const search = screen.getByRole("textbox", { name: "Поиск" });
    const trigger = screen.getByRole("button", { name: "Курсы" });
    const wrapper = trigger.parentElement;
    expect(wrapper).not.toBeNull();
    if (wrapper === null) {
      return;
    }

    search.focus();
    fireEvent.pointerEnter(wrapper, { pointerType: "mouse" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(search);
  });
});
