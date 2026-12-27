import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Suspense } from "react";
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
const typeMark = (name: string, value: string) => {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
};
const pickCourse = (title: string) => {
  fireEvent.click(screen.getByRole("button", { name: /^Курс:/u }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Курсы" })).getByRole("link", { name: title }),
  );
};
const result = () => screen.getByRole("status").textContent;
/** Said to screen readers; for the rest the sum is red. */
const failed = (sum: string) => `${sum}, не засчитывается`;

const fading = () => [...document.querySelectorAll("[data-fade-in]")];

const syllabus = (max?: number) =>
  PudPageSchema.parse({
    ...PAGE,
    grading: [
      {
        ...PAGE.grading[0],
        elements: [
          { name: "Семинары", weight: 0.4 },
          { name: "ДЗ", weight: 0.5, input_max: max },
          { name: "Доклад", weight: 0.1 },
        ],
        optional_exam: {
          weight: 0.6,
          when: "сессия модуля 3",
          skip_from: 7.5,
          skip_grade: 8,
          input_max: max,
        },
      },
    ],
  });

describe("grade calculator page", () => {
  beforeEach(() => {
    forgetCalculators("");
  });

  it("takes only whole marks for a work the syllabus rounds", () => {
    const page = PudPageSchema.parse({
      ...PAGE,
      grading: [
        {
          ...PAGE.grading[0],
          elements: [
            { name: "КР-1", rounded: true, weight: 0.4 },
            { name: "ДЗ", weight: 0.6 },
          ],
          optional_exam: undefined,
        },
      ],
    });
    const first = renderCalculator();
    set("КР-1", "7.5");
    first.unmount();

    renderCalculator({ page });
    const field = screen.getByRole("textbox", { name: "КР-1" });
    expect(field).toHaveValue("8");
    expect(slider("КР-1")).toHaveAttribute("step", "1");
    expect(slider("ДЗ")).toHaveAttribute("step", "0.1");
    typeMark("КР-1", "7");
    typeMark("КР-1", "7,5");
    typeMark("КР-1", "75");
    expect(field).toHaveValue("7");
    expect(result()).toBe("Итог2,80");
    typeMark("КР-1", "10");
    expect(field).toHaveValue("10");
  });

  it("clamps saved marks when a syllabus lowers the input limit", () => {
    const first = renderCalculator();
    set("КР-1", "10");
    first.unmount();
    const page = PudPageSchema.parse({
      ...PAGE,
      grading: [
        {
          ...PAGE.grading[0],
          elements: [
            { name: "КР-1", weight: 0.5, input_max: 8 },
            { name: "Экзамен", weight: 0.5 },
          ],
          optional_exam: undefined,
        },
      ],
    });
    renderCalculator({ page });
    const label = "КР-1, максимум 8,0";
    expect(slider(label)).toHaveAttribute("max", "8");
    expect(screen.getByRole("textbox", { name: label })).toHaveValue("8,0");
    expect(result()).toBe("Итог4,00");
  });

  it("limits both saved and new web development marks without rescaling their weights", () => {
    const first = renderCalculator({ page: syllabus() });
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    for (const name of ["Семинары", "ДЗ", "Доклад", "Экзамен"]) {
      set(name, "10");
    }
    first.unmount();
    renderCalculator({ page: syllabus(8) });
    for (const name of ["ДЗ", "Экзамен"]) {
      const label = `${name}, максимум 8,0`;
      expect(slider(label)).toHaveAttribute("max", "8");
      expect(screen.getByRole("textbox", { name: label })).toHaveValue("8,0");
      typeMark(label, "9");
      expect(slider(label)).toHaveValue("8");
    }
    expect(result()).toBe("Итог8,40");
  });

  it("keeps a grading assumption next to the calculated total", () => {
    const note = "Вес активности на семинарах (5 %) — предположение.";
    const page = PudPageSchema.parse({
      ...PAGE,
      grading: [{ ...PAGE.grading[0], calculator_note: note }],
    });
    renderCalculator({ page });
    set("КР-1", "10");
    expect(screen.getByRole("status")).toHaveTextContent(note);
  });

  it("counts the grade from the marks and keeps them through the exam checkbox", () => {
    renderCalculator();
    expect(result()).toBe("Итог0,00");
    set("КР-1", "7.4");
    expect(result()).toBe(failed("Итог2,96"));
    expect(screen.getAllByTitle("Вклад в итог").map((cell) => cell.textContent)).toEqual([
      "вклад в итог 2,96",
      "вклад в итог 0,00",
    ]);
    set("ДЗ", "8");
    expect(result()).toBe("Итог7,76");
    fireEvent.click(screen.getByRole("checkbox", { name: "Иду на экзамен" }));
    set("Экзамен", "5");
    expect(result()).toBe("Итог5,82");
  });

  it("tells a zero from no mark and takes a mark back", () => {
    renderCalculator();
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "нет оценки");
    fireEvent.click(slider("ДЗ"));
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "0");
    expect(result()).toBe(failed("Итог0,00"));
    fireEvent.change(screen.getByRole("textbox", { name: "ДЗ" }), { target: { value: "" } });
    expect(result()).toBe("Итог0,00");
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
    expect(result()).toBe("Итог4,80");
    type("99");
    expect(field).toHaveValue("9,9");
    expect(slider("КР-1")).toHaveValue("9.9");
    type("7,4");
    expect(slider("КР-1")).toHaveValue("7.4");
    expect(result()).toBe("Итог7,76");
    // Hundredths are taken in full, thousandths are not.
    type("7.456");
    expect(field).toHaveValue("7,45");
    expect(result()).toBe("Итог7,78");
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
    expect(result()).toBe(failed("Итог3,00"));
    set("ДЗ", "10");
    expect(result()).toBe(failed("Итог6,00"));
    set("КР-1", "4");
    expect(result()).toBe("Итог7,60");
    expect(screen.getByText("7,60")).not.toHaveClass("text-red");
    set("КР-1", "2");
    expect(result()).toBe(failed("Итог6,80"));
    expect(screen.getByText("6,80")).toHaveClass("text-red");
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
    expect(published.querySelectorAll(":scope fieldset:disabled input")).toHaveLength(5);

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
    expect(fading()).toEqual([]);
    pickCourse("Математический анализ");
    expect(result()).toBe("Итог0,00");
    const [title, works] = fading();
    expect(title).toHaveTextContent("Математический анализ");
    expect(works).toContainElement(slider("ДЗ"));
    pickCourse("Алгебра");
    // New elements, so the animation runs again.
    expect(fading()).toHaveLength(2);
    expect(fading()).not.toContain(works);
    expect(result()).toBe("Итог6,00");
    // A mark taken back stays taken back.
    fireEvent.change(screen.getByRole("textbox", { name: "ДЗ" }), { target: { value: "" } });
    pickCourse("Математический анализ");
    pickCourse("Алгебра");
    expect(result()).toBe("Итог0,00");
    expect(slider("ДЗ")).toHaveAttribute("aria-valuetext", "нет оценки");
  });

  it("never shows a sum it would not round to: 6,49 is not 6,50", () => {
    renderCalculator();
    typeMark("КР-1", "10");
    typeMark("ДЗ", "4,16");
    expect(result()).toBe("Итог6,49");
    typeMark("ДЗ", "4,17");
    expect(result()).toBe("Итог6,50");
  });

  it("keeps the calculator on screen while the next course loads, then shows only its works", async () => {
    const calculus = { ...COURSE, id: "calculus", title: "Математический анализ" };
    const grading = PAGE.grading.map((stage) => ({
      ...stage,
      elements: [
        { name: "Коллоквиум", weight: 0.4 },
        { name: "ДЗ", weight: 0.6 },
      ],
    }));
    const answer = Promise.withResolvers<undefined>();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        await answer.promise;
        return Response.json({ ...PAGE, ...calculus, grading });
      }),
    );
    renderWithApp(<Suspense fallback={<p>Скелет</p>}>{SCREEN}</Suspense>, {
      data: [
        [
          pudIndexQuery.queryKey,
          PudIndexSchema.parse(
            [COURSE, calculus].map((course) => ({ ...course, hasGrading: true })),
          ),
        ],
        [pudPageQuery("algebra").queryKey, PAGE],
      ],
      route: ROUTE,
    });
    set("ДЗ", "10");
    const picker = screen.getByRole("button", { name: /^Курс:/u });
    pickCourse("Математический анализ");
    // The old course stays, without a skeleton, until the new one is there.
    expect(screen.queryByText("Скелет")).toBeNull();
    expect(picker).toHaveTextContent("Алгебра");
    expect(result()).toBe("Итог6,00");
    await act(async () => {
      answer.resolve(undefined);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Курс:/u })).toHaveTextContent(
        "Математический анализ",
      );
    });
    expect(screen.getByRole("button", { name: /^Курс:/u })).toBe(picker);
    expect(slider("Коллоквиум")).toBeVisible();
    expect(screen.queryByRole("slider", { name: "КР-1" })).toBeNull();
    // The marks of algebra stay with algebra.
    expect(result()).toBe("Итог0,00");
    vi.unstubAllGlobals();
  });

  it("throws a 404 for a syllabus without a formula", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      renderCalculator({ index: INDEX.map((entry) => ({ ...entry, hasGrading: false })) }),
    ).toThrow(expect.objectContaining({ status: 404 }));
    consoleError.mockRestore();
  });

  it("keeps the calculator working when the course list fails and retries inside the picker", async () => {
    const calculus = { ...COURSE, id: "calculus", title: "Математический анализ" };
    const nextIndex = PudIndexSchema.parse(
      [COURSE, calculus].map((course) => ({ ...course, hasGrading: true })),
    );
    let attempt = 0;
    const retryAnswer = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith("pud/index.json")) {
          return Promise.resolve(new Response("not found", { status: 404 }));
        }
        attempt += 1;
        return attempt === 1
          ? Promise.resolve(new Response("down", { status: 503 }))
          : retryAnswer.promise;
      }),
    );
    try {
      renderWithApp(SCREEN, {
        data: [[pudPageQuery("algebra").queryKey, PAGE]],
        route: ROUTE,
      });
      set("ДЗ", "10");
      expect(result()).toBe("Итог6,00");

      fireEvent.click(screen.getByRole("button", { name: /^Курс:/u }));
      const dialog = screen.getByRole("dialog", { name: "Курсы" });
      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "Не удалось загрузить список курсов",
      );
      expect(dialog).toHaveTextContent("HTTP 503");

      const retryButton = within(dialog).getByRole("button", { name: "Повторить" });
      fireEvent.click(retryButton);
      await waitFor(() => {
        expect(retryButton).toHaveAttribute("aria-busy", "true");
      });
      expect(retryButton).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(retryButton);
      expect(attempt).toBe(2);
      expect(within(dialog).queryByText("Загружаем список курсов…")).toBeNull();

      await act(async () => {
        retryAnswer.resolve(Response.json(nextIndex));
        await Promise.resolve();
      });
      expect(
        await within(dialog).findByRole("link", { name: "Математический анализ" }),
      ).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows a loading state in the course picker while the course list is still pending", async () => {
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        return url.endsWith("pud/index.json")
          ? await answer.promise
          : new Response("not found", { status: 404 });
      }),
    );
    try {
      renderWithApp(SCREEN, {
        data: [[pudPageQuery("algebra").queryKey, PAGE]],
        route: ROUTE,
      });
      fireEvent.click(screen.getByRole("button", { name: /^Курс:/u }));
      const dialog = screen.getByRole("dialog", { name: "Курсы" });
      expect(within(dialog).getByRole("status")).toHaveTextContent("Загружаем список курсов…");

      await act(async () => {
        answer.resolve(Response.json(INDEX));
        await Promise.resolve();
      });
      expect(await within(dialog).findByRole("link", { name: "Алгебра" })).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
