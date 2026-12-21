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

const renderList = (route: string) => {
  renderWithApp(<PudListPage />, { data: [[pudIndexQuery.queryKey, INDEX]], route });
};

describe("syllabi list page", () => {
  it("links every course, folds the seminars into one row and puts courses without credits last", () => {
    renderList("/programs/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Планы учебных дисциплин");
    expect(screen.getByRole("link", { name: /^Алгебра/u })).toHaveAttribute(
      "href",
      "/programs/algebra/",
    );
    expect(screen.getByText("один из 2")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Веб-разработка/u })).toHaveAttribute(
      "href",
      "/programs/nis-web/",
    );
    expect(screen.getByRole("heading", { level: 2, name: "Без кредитов" })).toBeInTheDocument();
  });

  it("shows the courses as cards in the second variant", () => {
    renderList("/programs/?v=b");
    expect(
      screen.getByRole("heading", { level: 2, name: /Научно-исследовательский семинар/u }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Язык C\+\+/u })).toHaveAttribute(
      "href",
      "/programs/cpp/",
    );
  });
});
