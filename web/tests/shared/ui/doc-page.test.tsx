import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocPage } from "#web/shared/ui/doc-page.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("DocPage", () => {
  it("shows the parent, the heading, the metadata and the action", () => {
    renderWithApp(
      <DocPage
        actions={<a href="https://www.hse.ru/docs/1.html">Оригинал</a>}
        heading="Положение"
        meta="Редакция от 4 декабря"
        pageName="ПОПАТКУС"
        parentName="Документы"
        parentTo="/legal"
      >
        <p>Текст</p>
      </DocPage>,
      { route: "/legal/popatkus" },
    );
    expect(screen.getByRole("heading", { name: "Положение" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Документы" })).toHaveAttribute("href", "/legal");
    expect(screen.getByRole("link", { name: "Оригинал" })).toBeVisible();
    expect(screen.getByText("Редакция от 4 декабря")).toBeVisible();
  });
  it("leaves only the way back above the heading when hideCurrent is set", () => {
    renderWithApp(
      <DocPage
        actions={<a href="https://www.hse.ru/docs/1.html">Оригинал</a>}
        heading="Положение"
        hideCurrent
        meta="Редакция от 4 декабря"
        pageName="ПОПАТКУС"
        parentName="Документы"
        parentTo="/legal"
      >
        <p>Текст</p>
      </DocPage>,
      { route: "/legal/popatkus" },
    );
    expect(screen.getByRole("heading", { name: "Положение" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Навигация" })).toHaveTextContent(/^Документы$/u);
    expect(screen.getByRole("link", { name: "Документы" })).toHaveAttribute("href", "/legal");
  });
});
