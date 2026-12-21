import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { pudIndexQuery } from "#web/api/queries.ts";
import { PudIndexSchema } from "#web/domain/pud.ts";
import { Component as PudListPage } from "#web/features/pud/list-page.tsx";

import { renderWithApp } from "../../support/render.tsx";

const entry = (id: string, title: string, extra: object = {}) => ({
  credits: 4,
  hasGrading: true,
  id,
  modules: [1, 4],
  status: "обязательный",
  title,
  ...extra,
});

const INDEX = PudIndexSchema.parse([
  entry("algebra", "Алгебра"),
  entry("pe", "Физическая культура", { credits: 0 }),
  entry("nis-web", "Веб-разработка", {
    group: "nis",
    modules: [3, 4],
  }),
  entry("nis-ios", "Разработка под iOS", {
    group: "nis",
    modules: [3, 4],
  }),
  entry("cpp", "Язык C++", { modules: [3, 4] }),
]);

describe("syllabi list page", () => {
  it("lists syllabi by the starting module, seminars in one row and courses without credits last", () => {
    renderWithApp(<PudListPage />, {
      data: [[pudIndexQuery.queryKey, INDEX]],
      route: "/programs/",
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Планы учебных дисциплин");
    const groups = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(groups).toEqual(["Модуль 1", "Модуль 3", "Без кредитов"]);
    expect(screen.getByRole("link", { name: /Алгебра/u })).toHaveAttribute(
      "href",
      "/programs/algebra/",
    );
    expect(screen.getByText("2 по выбору")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Веб-разработка/u })).toHaveAttribute(
      "href",
      "/programs/nis-web/",
    );
  });
});
