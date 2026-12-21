import { fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { pudIndexQuery, pudPageQuery } from "#web/api/queries.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import { Component as PudPage } from "#web/features/pud/page.tsx";

import { renderWithApp } from "../../support/render.tsx";

const PAGE = PudPageSchema.parse({
  card: "https://www.hse.ru/ba/se/courses/1163594066.html",
  credits: 8,
  grading: [
    {
      elements: [
        { name: "КР-1", weight: 0.27, when: "модуль 1" },
        {
          name: "ИДЗ",
          parts: [
            { name: "ИДЗ-1", weight: 0.06, when: "модуль 1" },
            { date: "2026-12-25", name: "ИДЗ-2", weight: 0.06 },
          ],
          weight: 0.12,
        },
        { name: "Экзамен", weight: 0.61 },
      ],
      formulas: [
        { label: "С экзаменом", tex: String.raw`0.27\,\text{КР-1} + 0.73\,\text{Экзамен}` },
        {
          label: "Автомат",
          tex: String.raw`\text{КР-1}`,
          when: "Если КР-1 не ниже 8, экзамен можно не сдавать.",
        },
      ],
      modules: [1, 2],
      notes: ["Итог округляется до целого."],
    },
    {
      elements: [{ blocking: true, name: "Экзамен", threshold: 0.35, weight: 1 }],
      modules: [3, 4],
    },
  ],
  id: "algebra",
  modules: [1, 4],
  sections: [{ title: "Определители" }],
  status: "обязательный",
  summary: "Линейная алгебра.",
  teachers: [
    { name: "Иванов Иван" },
    { name: "Петров Пётр", url: "https://www.hse.ru/org/persons/1" },
  ],
  title: "Алгебра",
});

const INDEX = PudIndexSchema.parse([
  {
    credits: 8,
    hasGrading: true,
    id: "algebra",
    modules: [1, 4],
    status: "обязательный",
    title: "Алгебра",
  },
]);

const renderPage = (route: string) =>
  renderWithApp(
    <Routes>
      <Route element={<PudPage />} path="programs/:pudId" />
    </Routes>,
    {
      data: [
        [pudIndexQuery.queryKey, INDEX],
        [pudPageQuery("algebra").queryKey, PAGE],
      ],
      route,
    },
  );

describe("syllabus page", () => {
  it("shows every stage with weights in percent and the parts of a term", () => {
    renderPage("/programs/algebra/");
    expect(screen.getByRole("heading", { level: 1, name: "Алгебра" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Модули 1–2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Модули 3–4" })).toBeInTheDocument();
    expect(screen.getByText(/^27\s%$/u)).toBeInTheDocument();
    expect(screen.getByText(/ИДЗ-1, ИДЗ-2/u)).toBeInTheDocument();
    expect(screen.getByText(/блокирующий, порог 35\s%/u)).toBeInTheDocument();
    expect(screen.getByText("Итог округляется до целого.")).toBeInTheDocument();
  });

  it("switches between the cases of a formula", () => {
    renderPage("/programs/algebra/?v=b");
    expect(screen.getByRole("tab", { name: "С экзаменом" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.queryByText(/экзамен можно не сдавать/u)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Автомат" }));
    expect(screen.getByText("Если КР-1 не ниже 8, экзамен можно не сдавать.")).toBeInTheDocument();
  });

  it("lists every teacher and links the ones with a page", () => {
    renderPage("/programs/algebra/");
    expect(screen.getByText("Иванов Иван").closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: "Петров Пётр" })).toHaveAttribute(
      "href",
      "https://www.hse.ru/org/persons/1",
    );
  });

  it("throws a 404 for a course without a syllabus", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderPage("/programs/physics/")).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    consoleError.mockRestore();
  });
});
