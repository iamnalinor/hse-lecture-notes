import { fireEvent, screen, within } from "@testing-library/react";
import { Link, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pudIndexQuery, pudPageQuery } from "#web/api/queries.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import { Component as CalculatorPage } from "#web/features/grades/calculator-page.tsx";
import { Component as PudPage } from "#web/features/pud/page.tsx";
import { forgetCalculators } from "#web/shared/grading/kept.ts";

import { renderWithApp } from "../../support/render.tsx";

const PAGE = PudPageSchema.parse({
  card: "https://www.hse.ru/ba/se/courses/1163594066.html",
  credits: 8,
  final: "Равна оценке за 2 семестр",
  grading: [
    {
      elements: [
        { name: "КР-1", weight: 0.4, when: "24 октября" },
        { name: "ДЗ", weight: 0.6, when: "в течение семестра" },
      ],
      modules: [1, 2],
      optional_exam: { skip_from: 4, weight: 0.7, when: "сессия модуля 2" },
      rounding: "Арифметическое",
      rounding_by_default: false,
    },
    {
      elements: [
        { blocking: true, name: "Экзамен", threshold: 0.35, weight: 1, when: "сессия модуля 4" },
      ],
      modules: [3, 4],
      rounding: "Арифметическое",
      rounding_by_default: true,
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
      <Route element={<CalculatorPage />} path="grades/calculator/:pudId" />
    </Routes>,
    {
      data: [
        [pudIndexQuery.queryKey, INDEX],
        [pudPageQuery("algebra").queryKey, page],
      ],
      route,
    },
  );

const rows = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);
const formula = () => screen.getByRole("math").getAttribute("aria-label");

describe("syllabus page", () => {
  beforeEach(() => {
    forgetCalculators("");
  });

  it("changes the formula and the works with the exam checkbox, off at first", () => {
    renderPage("/programs/algebra/");
    expect(formula()).toBe("0,4 · КР-1 + 0,6 · ДЗ");
    expect(rows()).toEqual(["КР-124 октября40\u{A0}%", "ДЗв течение семестра60\u{A0}%"]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    expect(formula()).toBe("0,3 · (0,4 · КР-1 + 0,6 · ДЗ) + 0,7 · Экзамен");
    expect(rows()).toEqual([
      "КР-124 октября12\u{A0}%",
      "ДЗв течение семестра18\u{A0}%",
      "Экзаменнеблокирующийсессия модуля 270\u{A0}%",
    ]);
  });

  it("marks in the table the works whose own marks are rounded", () => {
    const [stage] = PAGE.grading;
    const [first, ...others] = stage?.elements ?? [];
    const page = PudPageSchema.parse({
      ...PAGE,
      grading: [{ ...stage, elements: [{ ...first, rounded: true }, ...others] }],
    });
    renderPage("/programs/algebra/", page);
    expect(rows()).toEqual(["КР-1округляется24 октября40\u{A0}%", "ДЗв течение семестра60\u{A0}%"]);
  });

  it("adds the weights up when bonuses lift them over the whole", () => {
    const [stage] = PAGE.grading;
    const bonus = PudPageSchema.parse({
      ...PAGE,
      grading: [
        { ...stage, elements: [...(stage?.elements ?? []), { name: "Бонус", weight: 0.05 }] },
      ],
    });
    renderPage("/programs/algebra/", bonus);
    expect(rows().at(-1)).toBe("Сумма105\u{A0}%");
  });

  it("leads to the calculator, which opens at the picked semester and exam", () => {
    const first = renderPage("/programs/algebra/");
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    fireEvent.click(screen.getByRole("link", { name: "В калькулятор" }));
    expect(screen.getByRole("button", { name: "Курс: Алгебра" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Иду на экзамен" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "2 семестр" }));
    first.unmount();

    renderPage("/programs/algebra/");
    expect(screen.getByRole("radio", { name: "2 семестр" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "1 семестр" }));
    expect(screen.getByRole("checkbox", { name: "Иду на экзамен" })).toBeChecked();
  });

  it("draws weights in percent and fills the lock of a blocking work", () => {
    const [stage] = PAGE.grading;
    if (stage === undefined) {
      throw new Error("the page has no grading");
    }
    const elements = stage.elements.map((el) => ({ ...el, blocking: el.name === "КР-1" }));
    const graded = { ...stage, elements, in_points: true, optional_exam: undefined };
    renderPage("/programs/algebra/", { ...PAGE, grading: [graded] });
    expect(formula()).toBe("40\u{A0}% · КР-1 + 60\u{A0}% · ДЗ");

    // An unescaped percent sign starts a TeX comment: the name of the work would be lost without an error.
    const drawn = [...screen.getByRole("math").querySelectorAll(".katex-html")].map(
      (term) => term.textContent,
    );
    expect(drawn[0]).toBe("40%⋅КР-1");
    expect(drawn.at(-1)).toBe("60%⋅ДЗ");
    const locks = screen.getByRole("math").querySelectorAll("rect");
    expect(locks).toHaveLength(1);
    expect(locks[0]).toHaveAttribute("fill", "currentColor");
  });

  it("switches semesters and says when the syllabus is silent about rounding", () => {
    renderPage("/programs/algebra/");
    expect(screen.queryByRole("link", { name: "по ПОПАТКУС" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "2 семестр" }));
    expect(rows()).toEqual(["Экзаменблокирующий, порог 3,5сессия модуля 4100\u{A0}%"]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("link", { name: "по ПОПАТКУС" })).toHaveAttribute(
      "href",
      "/legal/popatkus/#p_14",
    );
    expect(screen.getByText("Равна оценке за 2 семестр")).toBeInTheDocument();
  });

  it("opens another course at its own grading, whatever was picked for the first one", () => {
    const other = { ...PAGE, grading: PAGE.grading.slice(0, 1), id: "cpp", title: "C++" };
    renderWithApp(
      <>
        <Link to="/programs/cpp/">C++</Link>
        <Routes>
          <Route element={<PudPage />} path="programs/:pudId" />
        </Routes>
      </>,
      {
        data: [
          [pudIndexQuery.queryKey, [...INDEX, { ...INDEX[0], id: "cpp" }]],
          [pudPageQuery("algebra").queryKey, PAGE],
          [pudPageQuery("cpp").queryKey, other],
        ],
        route: "/programs/algebra/",
      },
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    fireEvent.click(screen.getByRole("radio", { name: "2 семестр" }));
    fireEvent.click(screen.getByRole("link", { name: "C++" }));
    expect(screen.getByRole("checkbox", { name: "Иду на экзамен" })).not.toBeChecked();
    expect(formula()).toBe("0,4 · КР-1 + 0,6 · ДЗ");
  });

  it("has no semester picker with one stage", () => {
    renderPage("/programs/algebra/", { ...PAGE, grading: PAGE.grading.slice(0, 1) });
    expect(screen.queryByRole("radio")).toBeNull();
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
