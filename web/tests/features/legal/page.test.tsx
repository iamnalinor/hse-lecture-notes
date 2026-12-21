import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { pudIndexQuery } from "#web/api/queries.ts";
import { PudIndexSchema } from "#web/domain/pud.ts";
import { Component as LegalPage } from "#web/features/legal/page.tsx";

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
  entry("nis-web", "Научно-исследовательский семинар «Веб-разработка»", {
    group: "nis",
    modules: [3, 4],
  }),
  entry("nis-ios", "Научно-исследовательский семинар «Разработка под iOS»", {
    group: "nis",
    modules: [3, 4],
  }),
  entry("cpp", "Язык C++", { modules: [3, 4] }),
]);

describe("documents page", () => {
  it("lists syllabi by the starting module, seminars in one row and courses without credits last", () => {
    renderWithApp(<LegalPage />, {
      catalog: { lectures: {}, legal: { documents: [], groups: [] }, preps: {}, programs: [] },
      data: [[pudIndexQuery.queryKey, INDEX]],
      route: "/legal/",
    });
    const section = screen.getByRole("region", { name: "Планы учебных дисциплин" });
    const groups = within(section)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(groups).toEqual(["Модуль 1", "Модуль 3", "Без кредитов"]);
    expect(within(section).getByRole("link", { name: /Алгебра/u })).toHaveAttribute(
      "href",
      "/programs/algebra/",
    );
    expect(within(section).getByText("2 по выбору")).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: /^Веб-разработка/u })).toHaveAttribute(
      "href",
      "/programs/nis-web/",
    );
  });
});
