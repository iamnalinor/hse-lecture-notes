import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocsMenu } from "#web/shared/layout/docs-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("DocsMenu", () => {
  it("links to the syllabi and to the legal documents", () => {
    renderWithApp(<DocsMenu />, { route: "/" });
    fireEvent.click(screen.getByRole("button", { name: "Документы" }));
    expect(screen.getByRole("link", { name: /Планы учебных дисциплин/u })).toHaveAttribute(
      "href",
      "/legal/#programs",
    );
    expect(screen.getByRole("link", { name: /Правовые документы/u })).toHaveAttribute(
      "href",
      "/legal/#legal",
    );
  });

  it("marks the syllabi as current on a syllabus page", () => {
    renderWithApp(<DocsMenu />, { route: "/programs/algebra/" });
    fireEvent.click(screen.getByRole("button", { name: "Документы" }));
    expect(screen.getByRole("link", { name: /Планы учебных дисциплин/u })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
