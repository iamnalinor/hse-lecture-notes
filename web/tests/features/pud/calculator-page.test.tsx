import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { pudIndexQuery, pudPageQuery } from "#web/api/queries.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import { Component as CalculatorPage } from "#web/features/pud/calculator-page.tsx";

import { renderWithApp } from "../../support/render.tsx";

const COURSE = {
  credits: 8,
  id: "algebra",
  modules: [1, 4],
  status: "обязательный",
  title: "Алгебра",
};
const PAGE = PudPageSchema.parse({
  ...COURSE,
  card: "https://www.hse.ru/ba/se/courses/1163594066.html",
  grading: [
    {
      elements: [
        { name: "КР-1", weight: 0.4 },
        { name: "ДЗ", weight: 0.6 },
      ],
      modules: [1, 2],
      optional_exam: { skip_from: 4, weight: 0.7, when: "сессия модуля 2" },
      rounding: "Арифметическое",
      rounding_by_default: false,
      wrap: false,
    },
  ],
  teachers: [],
});

const INDEX = PudIndexSchema.parse([{ ...COURSE, hasGrading: true }]);
const ROUTE = "/programs/algebra/calculator/";
const SCREEN = (
  <Routes>
    <Route element={<CalculatorPage />} path="programs/:pudId/calculator" />
  </Routes>
);

const renderCalculator = (index = INDEX) =>
  renderWithApp(SCREEN, {
    data: [
      [pudIndexQuery.queryKey, index],
      [pudPageQuery("algebra").queryKey, PAGE],
    ],
    route: ROUTE,
  });

describe("grade calculator page", () => {
  it("counts the grade from the typed marks and keeps them through the exam checkbox", () => {
    renderCalculator();
    const type = (name: string, value: string) => {
      fireEvent.change(screen.getByRole("textbox", { name: `${name}, оценка от 0 до 10` }), {
        target: { value },
      });
    };
    const result = () => screen.getByRole("status").textContent;
    expect(result()).toBe("ИтогВпиши свои оценки, и здесь появится итог–");
    type("КР-1", "7,5");
    expect(result()).toBe("Пока набраноПустые поля считаются как 03");
    type("ДЗ", "8");
    expect(result()).toBe("ИтогДо округления 7,88");
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    type("Экзамен", "5");
    expect(result()).toBe("ИтогДо округления 5,846");
    type("Экзамен", "11");
    expect(screen.getByRole("textbox", { name: /^Экзамен/u })).toBeInvalid();
    expect(result()).toMatch(/^Пока набрано/u);
  });

  it("takes no marks in the published page until its script runs", () => {
    const client = new QueryClient();
    client.setQueryData(pudIndexQuery.queryKey, INDEX);
    client.setQueryData(pudPageQuery("algebra").queryKey, PAGE);
    const published = document.createElement("div");
    published.innerHTML = renderToString(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[ROUTE]}>{SCREEN}</MemoryRouter>
      </QueryClientProvider>,
    );
    expect(published.querySelectorAll('input[type="text"]:disabled')).toHaveLength(2);

    renderCalculator();
    expect(screen.getByRole("textbox", { name: /^ДЗ/u })).toBeEnabled();
  });

  it("leads back to the syllabus", () => {
    renderCalculator();
    expect(screen.getByRole("link", { name: "Алгебра" })).toHaveAttribute(
      "href",
      "/programs/algebra/",
    );
  });

  it("throws a 404 for a syllabus without a formula", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderCalculator(INDEX.map((entry) => ({ ...entry, hasGrading: false })))).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    consoleError.mockRestore();
  });
});
