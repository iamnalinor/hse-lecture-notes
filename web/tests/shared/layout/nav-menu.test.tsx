import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CoursesMenu } from "#web/shared/layout/courses-menu.tsx";
import { DocsMenu } from "#web/shared/layout/docs-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

const popover = (button: HTMLElement) =>
  document.querySelector(`[id="${CSS.escape(button.getAttribute("aria-controls") ?? "")}"]`);

describe("NavMenu", () => {
  it("closes the open menu of the bar when another opens, which then waits for it to fade", () => {
    renderWithApp(
      <>
        <CoursesMenu />
        <DocsMenu />
      </>,
      { route: "/" },
    );
    const courses = screen.getByRole("button", { name: "Курсы" });
    const docs = screen.getByRole("button", { name: "Документы" });
    fireEvent.pointerEnter(courses.parentElement ?? courses, { pointerType: "mouse" });
    expect(courses).toHaveAttribute("aria-expanded", "true");
    expect(popover(courses)).not.toHaveAttribute("data-switched");
    fireEvent.pointerEnter(docs.parentElement ?? docs, { pointerType: "mouse" });
    expect(docs).toHaveAttribute("aria-expanded", "true");
    expect(courses).toHaveAttribute("aria-expanded", "false");
    expect(popover(docs)).toHaveAttribute("data-switched");
    expect(popover(courses)).not.toHaveAttribute("data-switched");
  });
});
