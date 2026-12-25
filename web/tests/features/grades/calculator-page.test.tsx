import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pudIndexQuery, pudPageQuery } from "#web/api/queries.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import { Component as CalculatorPage } from "#web/features/grades/calculator-page.tsx";
import { forgetCalculators } from "#web/shared/grading/kept.ts";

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
    },
  ],
  teachers: [],
});

const INDEX = PudIndexSchema.parse([{ ...COURSE, hasGrading: true }]);
const ROUTE = "/grades/calculator/algebra/";
const SCREEN = (
  <Routes>
    <Route element={<CalculatorPage />} path="grades/calculator/:pudId" />
  </Routes>
);

const renderCalculator = ({ index = INDEX, page = PAGE } = {}) =>
  renderWithApp(SCREEN, {
    data: [
      [pudIndexQuery.queryKey, index],
      [pudPageQuery("algebra").queryKey, page],
    ],
    route: ROUTE,
  });

const slider = (name: string) => screen.getByRole("slider", { name });
const set = (name: string, value: string) => {
  fireEvent.change(slider(name), { target: { value } });
};
const pickCourse = (value: string) => {
  fireEvent.change(screen.getByRole("combobox", { name: "Курс" }), { target: { value } });
};
const result = () => screen.getByRole("status").textContent;
/** Said to screen readers; for the rest the sum is red. */
const failed = (sum: string) => `${sum}, не засчитывается`;

describe("grade calculator page", () => {
  beforeEach(() => {
    forgetCalculators("");
  });

  it("counts the grade from the marks and keeps them through the exam checkbox", () => {
    renderCalculator();
    expect(result()).toBe("Итог0,0");
    set("КР-1", "7.4");
    expect(result()).toBe(failed("Итог2,9"));
    expect(screen.getAllByTitle("Вклад в итог").map((cell) => cell.textContent)).toEqual([
      "2,96",
      "0,00",
    ]);
    set("ДЗ", "8");
    expect(result()).toBe("Итог7,7");
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    set("Экзамен", "5");
    expect(result()).toBe("Итог5,8");
  });

  it("tells a zero from no mark and takes a mark back", () => {
    renderCalculator();
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "нет оценки");
    fireEvent.click(slider("ДЗ"));
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "0,0");
    expect(result()).toBe(failed("Итог0,0"));
    fireEvent.change(screen.getByRole("textbox", { name: "ДЗ" }), { target: { value: "" } });
    expect(result()).toBe("Итог0,0");
  });

  it("keeps the slider and the typed number in step", () => {
    renderCalculator();
    const field = screen.getByRole("textbox", { name: "КР-1" });
    const type = (value: string) => {
      fireEvent.change(field, { target: { value } });
    };
    expect(field).toHaveAttribute("placeholder", "0,0");
    set("ДЗ", "8");
    expect(screen.getByRole("textbox", { name: "ДЗ" })).toHaveValue("8,0");
    type("abc");
    expect(field).toHaveValue("");
    expect(result()).toBe("Итог4,8");
    type("99");
    expect(field).toHaveValue("9,9");
    expect(slider("КР-1")).toHaveValue("9.9");
    type("7,4");
    type("7.45");
    expect(field).toHaveValue("7,4");
    expect(slider("КР-1")).toHaveValue("7.4");
    expect(result()).toBe("Итог7,7");
    type("7");
    expect(field).toHaveValue("7");
    fireEvent.blur(field);
    expect(field).toHaveValue("7,0");
  });

  it("shows a passing sum in red while a blocking work is under its threshold or empty", () => {
    const grading = PAGE.grading.map((stage) => ({
      ...stage,
      elements: stage.elements.map((work) => ({ ...work, blocking: true, threshold: 0.35 })),
    }));
    renderCalculator({ page: { ...PAGE, grading } });
    set("ДЗ", "5");
    expect(result()).toBe(failed("Итог3,0"));
    set("ДЗ", "10");
    expect(result()).toBe(failed("Итог6,0"));
    set("КР-1", "4");
    expect(result()).toBe("Итог7,6");
    expect(screen.getByText("7,6")).not.toHaveClass("text-red");
    set("КР-1", "2");
    expect(result()).toBe(failed("Итог6,8"));
    expect(screen.getByText("6,8")).toHaveClass("text-red");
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
    expect(published.querySelectorAll(":scope fieldset:disabled :is(input, select)")).toHaveLength(
      6,
    );

    renderCalculator();
    expect(screen.getByRole("slider", { name: "ДЗ" })).toBeEnabled();
  });

  it("leads back to the syllabus", () => {
    renderCalculator();
    expect(screen.getByRole("link", { name: "ПУД" })).toHaveAttribute("href", "/programs/algebra/");
  });

  it("keeps the marks of a course while another one is open", () => {
    const calculus = { ...COURSE, id: "calculus", title: "Математический анализ" };
    renderWithApp(SCREEN, {
      data: [
        [
          pudIndexQuery.queryKey,
          PudIndexSchema.parse(
            [COURSE, calculus].map((course) => ({ ...course, hasGrading: true })),
          ),
        ],
        [pudPageQuery("algebra").queryKey, PAGE],
        [pudPageQuery("calculus").queryKey, { ...PAGE, ...calculus }],
      ],
      route: ROUTE,
    });
    set("ДЗ", "10");
    pickCourse("calculus");
    expect(result()).toBe("Итог0,0");
    pickCourse("algebra");
    expect(result()).toBe("Итог6,0");
    // A mark taken back stays taken back.
    fireEvent.change(screen.getByRole("textbox", { name: "ДЗ" }), { target: { value: "" } });
    pickCourse("calculus");
    pickCourse("algebra");
    expect(result()).toBe("Итог0,0");
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "нет оценки");
  });

  it("throws a 404 for a syllabus without a formula", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      renderCalculator({ index: INDEX.map((entry) => ({ ...entry, hasGrading: false })) }),
    ).toThrow(expect.objectContaining({ status: 404 }));
    consoleError.mockRestore();
  });
});
