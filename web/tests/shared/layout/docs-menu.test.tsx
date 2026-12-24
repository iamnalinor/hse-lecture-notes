import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocsMenu } from "#web/shared/layout/docs-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("DocsMenu", () => {
  it("links to the legal documents first, then to the syllabi", () => {
    renderWithApp(<DocsMenu />, { route: "/" });
    fireEvent.click(screen.getByRole("button", { name: "Документы" }));
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/legal/",
      "/programs/",
    ]);
    expect(screen.getByRole("link", { name: /Планы учебных дисциплин/u })).toHaveAttribute(
      "href",
      "/programs/",
    );
    expect(screen.getByRole("link", { name: /Правовые документы/u })).toHaveAttribute(
      "href",
      "/legal/",
    );
  });

  it("names the syllabi on the button and marks them as current on a syllabus page", () => {
    renderWithApp(<DocsMenu />, { route: "/programs/algebra/" });
    fireEvent.click(screen.getByRole("button", { name: "ПУДы" }));
    expect(screen.getByRole("link", { name: /Планы учебных дисциплин/u })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
