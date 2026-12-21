import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { CurriculumSchema } from "#web/domain/curriculum.ts";
import { PudIndexSchema } from "#web/domain/pud.ts";
import { Component as PudListPage } from "#web/features/pud/list-page.tsx";

import { renderWithApp } from "../../support/render.tsx";

const entry = (id: string, title: string, extra: object = {}) => ({
  credits: 4,
  hasGrading: true,
  hours: 152,
  id,
  modules: [1, 4],
  status: "обязательный",
  title,
  ...extra,
});

const INDEX = PudIndexSchema.parse([
  entry("algebra", "Алгебра", { hours: 304 }),
  entry("ai-exam", "Экзамен по ИИ", { credits: 0, modules: [3, 3] }),
  entry("nis-web", "Веб-разработка", { group: "nis", modules: [1, 3] }),
  entry("nis-ios", "Разработка под iOS", { group: "nis", modules: [1, 3] }),
  entry("cpp", "Язык C++", { modules: [3, 4] }),
  entry("history", "История", {}),
]);

const discipline = (id: string, category: string, hours = [1, 1, 1, 1]) => ({
  attestations: [4],
  category,
  credits: 4,
  hours,
  id,
  name: id,
  short: id,
});

const CURRICULUM = CurriculumSchema.parse({
  categories: [
    { id: "math", label: "Математика", name: "Математика" },
    { id: "prog", label: "Программирование", name: "Программирование" },
    { id: "other", label: "Непрофильные", name: "Непрофильные дисциплины" },
  ],
  disciplines: [
    discipline("algebra", "math"),
    discipline("cpp", "prog", [0, 0, 40, 40]),
    discipline("nis", "prog", [10, 14, 20, 0]),
    discipline("history", "other"),
  ],
  module_spans: [],
  title: "План",
});

describe("syllabi list page", () => {
  it("splits the syllabi into the blocks of the study plan", () => {
    renderWithApp(<PudListPage />, {
      data: [
        [pudIndexQuery.queryKey, INDEX],
        [curriculumQuery.queryKey, CURRICULUM],
      ],
      route: "/programs/",
    });
    const blocks = screen.getAllByRole("region");
    expect(blocks.map((block) => block.getAttribute("aria-labelledby"))).toEqual([
      "block-math",
      "block-prog",
      "block-other",
    ]);
    const [math, prog, other] = blocks;
    expect(within(math ?? document.body).getByRole("link", { name: /Алгебра/u })).toHaveAttribute(
      "href",
      "/programs/algebra/",
    );
    expect(within(math ?? document.body).getByText("4 кредита · 304 часа")).toBeInTheDocument();
    expect(within(prog ?? document.body).getByText("1 из 2")).toBeInTheDocument();
    // The order of the study plan: the seminar starts in module 1, C++ in module 3.
    expect(
      within(prog ?? document.body)
        .getAllByRole("listitem")
        .filter((item) => item.parentElement?.parentElement === prog)
        .map((item) => item.id),
    ).toEqual(["nis", ""]);
    expect(
      within(other ?? document.body)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/programs/history/", "/programs/ai-exam/"]);
  });
});
