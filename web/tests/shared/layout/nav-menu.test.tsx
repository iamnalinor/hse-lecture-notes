import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CoursesMenu } from "#web/shared/layout/courses-menu.tsx";
import { DocsMenu } from "#web/shared/layout/docs-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("NavMenu", () => {
  it("closes the other menu of the bar at once when one opens", () => {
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
    fireEvent.pointerEnter(docs.parentElement ?? docs, { pointerType: "mouse" });
    expect(docs).toHaveAttribute("aria-expanded", "true");
    expect(courses).toHaveAttribute("aria-expanded", "false");
  });
});
