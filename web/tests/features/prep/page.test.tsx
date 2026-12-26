import { screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { expect, it } from "vitest";

import { docMetaQuery, fragmentQuery } from "#web/api/queries.ts";
import { CatalogSchema } from "#web/domain/schemas.ts";
import { Component as PrepPage } from "#web/features/prep/page.tsx";

import { renderWithApp } from "../../support/render.tsx";

const SECTION = "sec:kr3:cheatsheets";

const renderPrep = (toc: readonly { id: string; level: number; text: string }[], html: string) =>
  renderWithApp(
    <Routes>
      <Route element={<PrepPage />} path=":course/kr3" />
    </Routes>,
    {
      catalog: CatalogSchema.parse({
        courses: {
          discrete: {
            full: "Дискретная математика",
            id: "discrete",
            name: "Дискретная математика",
          },
        },
        lectures: {},
        order: ["discrete"],
        preps: {
          discrete: [
            { cheatsheets: ["cards", "columns", "table"], id: "kr3", pdf: false, title: "КР-3" },
          ],
        },
      }),
      data: [
        [docMetaQuery("discrete", "kr3").queryKey, { toc }],
        [fragmentQuery("discrete", "kr3").queryKey, html],
      ],
      route: "/discrete/kr3",
    },
  );

const names = (root: HTMLElement) =>
  within(root)
    .getAllByRole("link", { name: /Карточки|Колонки|Таблица/u })
    .map((link) => link.textContent);

it("puts the cheat sheets into their section", () => {
  const { container } = renderPrep(
    [{ id: SECTION, level: 1, text: "Чит-листы" }],
    `<section id="${SECTION}"><h1>Чит-листы</h1><p>Можно распечатать обе.</p></section>`,
  );
  const section = container.querySelector<HTMLElement>("section");
  expect(section === null ? [] : names(section)).toStrictEqual(["Карточки", "Колонки", "Таблица"]);
  expect(names(container)).toHaveLength(3);
});

it("keeps the cheat sheets in the header of a page without the section", () => {
  renderPrep([], "<p>Текст</p>");
  expect(names(screen.getByRole("banner"))).toStrictEqual(["Карточки", "Колонки", "Таблица"]);
});
