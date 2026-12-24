import { fireEvent, screen, within } from "@testing-library/react";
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
    {
      lecturer: true,
      name: "Петров Пётр",
      photo: "pud/photos/1.jpg",
      url: "https://www.hse.ru/org/persons/1",
    },
  ],
  title: "Алгебра",
  volume: "304 часа: 72 — лекции, 232 — самостоятельная работа",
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

const renderPage = (route: string, page = PAGE) =>
  renderWithApp(
    <Routes>
      <Route element={<PudPage />} path="programs/:pudId" />
    </Routes>,
    {
      data: [
        [pudIndexQuery.queryKey, INDEX],
        [pudPageQuery("algebra").queryKey, page],
      ],
      route,
    },
  );

/** Rows of the weights: the name with its details and the percent. */
const weights = (stage: string) => {
  const [list] = within(screen.getByRole("region", { name: stage })).getAllByRole("list");
  return [...(list?.children ?? [])].map((row) => row.textContent);
};

describe("syllabus page", () => {
  it("shows the weights of every stage at once, with parts, dates and thresholds", () => {
    renderPage("/programs/algebra/");
    expect(weights("Модули 1–2")).toEqual([
      "КР-1модуль 127\u{A0}%",
      "ИДЗ12\u{A0}%",
      "ИДЗ-1модуль 16\u{A0}%",
      "ИДЗ-225 декабря6\u{A0}%",
      "Экзамен61\u{A0}%",
    ]);
    expect(weights("Модули 3–4")).toEqual(["Экзаменблокирующий, порог 35\u{A0}%100\u{A0}%"]);
    expect(screen.getByText("Автомат")).toBeInTheDocument();
    expect(screen.getByText("Если КР-1 не ниже 8, экзамен можно не сдавать.")).toBeInTheDocument();
    expect(screen.queryByText(/Веса в сумме/u)).toBeNull();
  });

  it("splits the hours of the course only when the syllabus does", () => {
    renderPage("/programs/algebra/");
    expect(screen.getByText("304 часа")).toBeInTheDocument();
    expect(screen.getByText("лекции").parentElement).toHaveTextContent("72 ч");
    expect(screen.getByRole("link", { name: "курс на hse.ru" })).toHaveAttribute("href", PAGE.card);
  });

  it("keeps the title block of a syllabus without a split to one line of facts", () => {
    renderPage("/programs/algebra/", { ...PAGE, volume: "190 часов" });
    expect(screen.getByText("190 часов")).toBeInTheDocument();
    expect(screen.queryByText("лекции")).toBeNull();
    expect(screen.queryByRole("group", { name: "Вариант оформления" })).toBeNull();
  });

  it("lists every teacher and links the ones with a page", () => {
    renderPage("/programs/algebra/");
    const teachers = screen.getByRole("region", { name: "Преподаватели" });
    const [plain, linked] = within(teachers).getAllByRole("listitem");
    expect(plain).toHaveTextContent("Иванов");
    expect(plain).not.toHaveTextContent("лектор");
    expect(linked).toHaveTextContent("лектор");
    expect(within(teachers).getAllByRole("link")).toHaveLength(1);
    expect(within(teachers).getByRole("link", { name: /Петров/u })).toHaveAttribute(
      "href",
      "https://www.hse.ru/org/persons/1",
    );
    expect(plain?.querySelector("img")).toBeNull();
    expect(linked?.querySelector("img")).toHaveAttribute("src", "/data/pud/photos/1.jpg");
  });

  it("leaves the initials of a teacher whose photo does not load", () => {
    renderPage("/programs/algebra/");
    const photo = document.querySelector('img[src*="photos"]');
    if (photo === null) {
      throw new Error("Missing teacher photo");
    }
    fireEvent.error(photo);
    expect(document.querySelector('img[src*="photos"]')).toBeNull();
    expect(screen.getByText("ПП")).toBeInTheDocument();
  });

  it("throws a 404 for a course without a syllabus", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderPage("/programs/physics/")).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    consoleError.mockRestore();
  });
});
