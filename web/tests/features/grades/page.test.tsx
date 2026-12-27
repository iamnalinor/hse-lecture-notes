import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pudIndexQuery, pudPageQuery } from "#web/api/queries.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import { Component as CalculatorPage } from "#web/features/grades/calculator-page.tsx";
import { Component as GradesPage } from "#web/features/grades/page.tsx";
import { fillCalculator } from "#web/shared/grading/kept.ts";
import { saveStudent } from "#web/shared/grading/student.ts";

import { renderWithApp } from "../../support/render.tsx";

const PUD = {
  credits: 8,
  id: "algebra",
  modules: [1, 4],
  status: "обязательный",
  title: "Алгебра",
};
const PAGE = PudPageSchema.parse({
  ...PUD,
  card: "https://www.hse.ru/ba/se/courses/1163594066.html",
  grading: [
    {
      elements: [
        { name: "КР-1", weight: 0.4 },
        { name: "ИДЗ", parts: [{ name: "ИДЗ-1" }, { name: "ИДЗ-2" }], weight: 0.2 },
        { name: "Экзамен", weight: 0.4 },
      ],
      modules: [1, 2],
      rounding: "Арифметическое",
      rounding_by_default: false,
    },
  ],
  teachers: [],
});

const AIYA_PAGE = PudPageSchema.parse({
  ...PAGE,
  grading: [
    {
      elements: [
        { name: "КР", weight: 0.6 },
        { name: "ДЗ", weight: 0.2 },
        { name: "Защита ДЗ", weight: 0.2 },
      ],
      modules: [2, 3],
      rounding: "Арифметическое",
      rounding_by_default: false,
    },
  ],
  id: "aiya",
});

const ANSWER = {
  courses: [
    {
      calculator: {
        isExamTaken: false,
        marks: { "ИДЗ/ИДЗ-1": 9, "КР-1": 7.5 },
        modules: [1, 2],
      },
      elements: [
        { high: 7.5, low: 7.5, name: "КР-1" },
        { name: "ИДЗ", parts: [{ high: 9, low: 9, max: 10, name: "ИДЗ-1" }, { name: "ИДЗ-2" }] },
        { name: "Экзамен" },
      ],
      id: "algebra",
      title: "Алгебра",
      updatedAt: Date.parse("2026-12-26T10:00:00Z"),
    },
    {
      calculator: { isExamTaken: false, marks: { ДЗ: 3, "Защита ДЗ": 1.5 }, modules: [2, 3] },
      elements: [
        { name: "КР", unknown: true },
        {
          cases: [
            { mark: 3, when: "Если сдал до дедлайна" },
            { mark: 2.5, when: "Если сдал со штрафом 0.75x" },
          ],
          high: 3,
          low: 2.5,
          name: "ДЗ",
          parts: [
            {
              cases: [
                { mark: 7, when: "Если сдал до дедлайна" },
                { mark: 5.25, when: "Если сдал со штрафом 0.75x" },
              ],
              high: 7,
              low: 5.25,
              max: 7,
              name: "ДЗ-1",
            },
          ],
        },
        { guessed: true, high: 1.5, low: 1.5, name: "Защита ДЗ", note: "Предположение" },
      ],
      id: "aiya",
      title: "АиАЯ",
      updatedAt: Date.parse("2026-12-26T10:00:00Z"),
    },
  ],
  group: "БПИ261",
};

const algebraMarks = (exam: number) => ({
  "ИДЗ/ИДЗ-1": 10,
  "ИДЗ/ИДЗ-2": 10,
  "КР-1": 10,
  Экзамен: exam,
});

const answers = vi.fn<typeof fetch>();
const respond = (status: number, body: object) => {
  answers.mockResolvedValueOnce(Response.json(body, { status }));
};
const sent = (at: number): unknown => JSON.parse(answers.mock.calls[at]?.[1]?.body as string);

const renderGrades = ({ page = PAGE, route = "/grades/" } = {}) =>
  renderWithApp(
    <Routes>
      <Route element={<GradesPage />} path="grades" />
      <Route element={<CalculatorPage />} path="grades/calculator/:pudId" />
    </Routes>,
    {
      data: [
        [pudIndexQuery.queryKey, PudIndexSchema.parse([{ ...PUD, hasGrading: true }])],
        [pudPageQuery("algebra").queryKey, page],
        [pudPageQuery("aiya").queryKey, AIYA_PAGE],
      ],
      route,
    },
  );

const groupField = () => screen.getByRole("combobox", { name: "Группа" });

const press = (key: string, options?: { readonly altKey?: boolean }) => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...options });
};

const submit = (name: string, group: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" }), {
    target: { value: name },
  });
  fireEvent.click(groupField());
  fireEvent.click(screen.getByRole("option", { name: group }));
  fireEvent.click(screen.getByRole("button", { name: "Показать оценки" }));
};

const openCourse = (title: string) => {
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Курсы" })).getByRole("link", {
      name: (name) => name.startsWith(title),
    }),
  );
};

const rowsOf = (course: string) =>
  within(screen.getByRole("region", { name: course }))
    .getAllByRole("row")
    .map((row) => row.textContent);

/** The marks of the last visit are replaced with new ones. */
const updated = async () => {
  await waitFor(() => {
    expect(screen.getByText(/^Обновлено/u)).toBeVisible();
    expect(screen.queryByText("Обновляем оценки")).toBeNull();
  });
};

const exam = () => screen.getByRole("checkbox", { name: "Иду на экзамен" });
const work = () => screen.getByRole("textbox", { name: "КР-1" });

describe("grades page", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
    vi.stubGlobal("fetch", answers);
  });
  afterEach(() => {
    answers.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    act(() => {
      saveStudent(undefined);
    });
  });

  it("keeps the form with a busy button until the marks come, and remembers the student then", async () => {
    const answer = Promise.withResolvers<Response>();
    answers.mockReturnValueOnce(answer.promise);
    const first = renderGrades();
    expect(screen.getByRole("link", { name: "@grades_hse_bot" })).toHaveAttribute(
      "href",
      "https://t.me/grades_hse_bot",
    );
    expect(groupField()).toHaveTextContent("Выбери группу");
    submit(" примеров  афанасий борисович", "БПИ261");
    const button = screen.getByRole("button", { name: "Показать оценки" });
    await waitFor(() => {
      expect(button).toHaveAttribute("aria-disabled", "true");
    });
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" })).toBeVisible();
    expect(screen.queryByText(/Загружаем/u)).toBeNull();
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
    await waitFor(() => {
      expect(sent(0)).toEqual({
        group: "БПИ261",
        name: "Примеров Афанасий Борисович",
      });
    });
    await act(async () => {
      answer.resolve(Response.json(ANSWER));
      await Promise.resolve();
    });
    expect(await screen.findByText("Афанасий Примеров, БПИ261")).toBeVisible();
    expect(answers).toHaveBeenCalledTimes(1);
    first.unmount();

    respond(200, ANSWER);
    renderGrades();
    expect(await screen.findByRole("region", { name: "Алгебра" })).toBeVisible();
  });

  it("lists the courses with their sums and shows one course with every mark and what it adds", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    const list = await screen.findByRole("navigation", { name: "Курсы" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Алгебранакоплено 3,90", "АиАЯнакоплено ≈\u{A0}0,80–0,90"]);
    const folded = [
      "РаботаОценкаВесВклад",
      "КР-17,540\u{A0}%3,00",
      "ИДЗ4,520\u{A0}%0,90",
      "Экзамен–40\u{A0}%–",
      "Накоплено3,90",
    ];
    expect(rowsOf("Алгебра")).toEqual(folded);
    const toggle = screen.getByRole("button", { name: "ИДЗ" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(rowsOf("Алгебра")).toEqual([
      ...folded.slice(0, 3),
      "ИДЗ-19,010\u{A0}%0,90",
      "ИДЗ-2–10\u{A0}%–",
      ...folded.slice(3),
    ]);
    fireEvent.click(toggle);
    expect(rowsOf("Алгебра")).toEqual(folded);
    openCourse("АиАЯ");
    // Without styles the page is a phone's: the list is gone with the link.
    expect(screen.getByRole("link", { name: "Все курсы" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "ДЗ" }));
    const row = (name: string) => rowsOf("АиАЯ").find((text) => text.startsWith(name));
    expect(row("КР")).toBe("КРнет данных60\u{A0}%–");
    expect(row("Защита")).toBe("Защита ДЗПредположение≈\u{A0}1,520\u{A0}%0,30");
    expect(row("Накоплено")).toBe("Накоплено≈\u{A0}0,80–0,90");
    // The mark depends on when it was handed in: the dotted line says how.
    const mark = screen.getByRole("button", { name: "5,25–7" });
    expect(mark).toHaveAccessibleDescription(
      "Если сдал до дедлайна 7 Если сдал со штрафом 0.75x 5,25",
    );
    fireEvent.click(mark);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Если сдал со штрафом 0.75x 5,25");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.queryByRole("region", { name: "Алгебра" })).toBeNull();
  });

  it("cuts an accumulated sum instead of rounding it up to a grade it is not", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    const [algebra] = ANSWER.courses;
    respond(200, {
      ...ANSWER,
      courses: [
        { ...algebra, calculator: { ...algebra?.calculator, marks: algebraMarks(1.2475) } },
      ],
    });
    const first = renderGrades();
    expect(await screen.findByText("6,49")).toBeVisible();
    first.unmount();
    act(() => {
      saveStudent({ group: "БПИ262", name: "Примеров Афанасий" });
    });
    respond(200, {
      ...ANSWER,
      courses: [{ ...algebra, calculator: { ...algebra?.calculator, marks: algebraMarks(1.25) } }],
    });
    renderGrades();
    expect(await screen.findByText("6,50")).toBeVisible();
  });

  it("opens the calculator with the marks filled in", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    const algebra = await screen.findByRole("region", { name: "Алгебра" });
    fireEvent.click(within(algebra).getByRole("link", { name: /^В калькулятор/u }));
    expect(screen.getByRole("textbox", { name: "КР-1" })).toHaveValue("7,5");
    expect(screen.getByRole("textbox", { name: "ИДЗ-1" })).toHaveValue("9,0");
    expect(screen.getByRole("textbox", { name: "Экзамен" })).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("Итог3,90");
  });

  it("takes the marks and the exam from the sheets again, and forgets them with the student", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    fillCalculator("algebra", { isExamTaken: true, marks: { "КР-1": 2 }, stage: "1-2" });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const [algebra, aiya] = ANSWER.courses;
    const marks = { "КР-1": 8.25 };
    respond(200, {
      ...ANSWER,
      courses: [{ ...algebra, calculator: { ...algebra?.calculator, marks } }, aiya],
    });
    const first = renderGrades();
    fireEvent.click(await screen.findByRole("link", { name: "В калькулятор: Алгебра" }));
    expect(screen.getByRole("textbox", { name: "КР-1" })).toHaveValue("8,25");
    first.unmount();
    setItem.mockRestore();

    respond(200, ANSWER);
    const second = renderGrades();
    fireEvent.click(await screen.findByRole("button", { name: "Изменить" }));
    // The form keeps the student at hand, the browser does not.
    expect(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" })).toHaveValue(
      "Примеров Афанасий",
    );
    expect(groupField()).toHaveTextContent("БПИ261");
    expect(screen.queryByText("Афанасий Примеров, БПИ261")).toBeNull();
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
    second.unmount();
    renderGrades({ route: "/grades/calculator/algebra/" });
    expect(screen.getByRole("textbox", { name: "КР-1" })).toHaveValue("");
  });

  it("sets the optional exam and the marks as in the sheets after they were changed by hand", async () => {
    const page = {
      ...PAGE,
      grading: PAGE.grading.map((stage) => ({
        ...stage,
        elements: stage.elements.slice(0, 2),
        optional_exam: {
          skip_from: 4,
          skip_needs_all: false,
          skip_rounded: false,
          weight: 0.4,
          when: "сессия",
        },
      })),
    };
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    const open = async (isExamTaken: boolean) => {
      const [algebra] = ANSWER.courses;
      const calculator = { ...algebra?.calculator, isExamTaken };
      respond(200, { ...ANSWER, courses: [{ ...algebra, calculator }] });
      const view = renderGrades({ page });
      await updated();
      fireEvent.click(await screen.findByRole("link", { name: "В калькулятор: Алгебра" }));
      return view;
    };

    const first = await open(false);
    expect(exam()).not.toBeChecked();
    fireEvent.click(exam());
    fireEvent.change(work(), { target: { value: "" } });
    first.unmount();

    const second = await open(false);
    expect(exam()).not.toBeChecked();
    expect(work()).toHaveValue("7,5");
    second.unmount();

    await open(true);
    expect(exam()).toBeChecked();
  });

  it("empties an open calculator when another tab changes the student", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    fireEvent.click(await screen.findByRole("link", { name: "В калькулятор: Алгебра" }));
    expect(work()).toHaveValue("7,5");
    // Still being typed.
    fireEvent.change(work(), { target: { value: "8,5" } });
    act(() => {
      localStorage.setItem(
        "hse_grades_student",
        JSON.stringify({ group: "БПИ262", name: "Другой Олег", since: "1" }),
      );
      globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_grades_student" }));
    });
    expect(screen.getByRole("textbox", { name: "КР-1" })).toHaveValue("");
  });

  it("shows a mark changed in another tab even in the field being typed in", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    fireEvent.click(await screen.findByRole("link", { name: "В калькулятор: Алгебра" }));
    fireEvent.change(work(), { target: { value: "8," } });
    expect(work()).toHaveValue("8,");
    act(() => {
      const key = "hse_grades_calculators";
      const kept = localStorage.getItem(key) ?? "";
      localStorage.setItem(key, kept.replace('"КР-1":8', '"КР-1":9'));
      globalThis.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(work()).toHaveValue("9,0");
  });

  it("keeps the old marks and offers a retry when an update fails", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    await screen.findByRole("region", { name: "Алгебра" });
    respond(500, {});
    // The network is back long after the marks were read.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    act(() => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/прежние.*HTTP 500/u);
    expect(screen.getByRole("region", { name: "Алгебра" })).toBeVisible();
    respond(200, ANSWER);
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(answers).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("offers a new version of the site when the answer has another form, without the details", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, { courses: [{ id: "algebra" }], group: "БПИ261" });
    renderGrades();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Не удалось загрузить оценкиСайт обновился, а эта вкладка открыта на старой версииОбновить$/u,
    );
    expect(screen.queryByRole("button", { name: "Повторить" })).toBeNull();
  });

  it("offers a new version of the site on the first sign-in too", async () => {
    respond(200, { courses: [{ id: "algebra" }], group: "БПИ261" });
    renderGrades();
    submit("Примеров Афанасий", "БПИ261");
    expect(await screen.findByRole("button", { name: "Обновить" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Показать оценки" })).toBeNull();
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
  });

  it("asks for the marks anew after another tab has signed out", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    await updated();
    act(() => {
      localStorage.clear();
      globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_grades_student" }));
    });
    respond(404, { code: "student_not_found", message: "Не нашли такого студента в этой группе." });
    submit("Примеров Афанасий", "БПИ261");
    expect(await screen.findByRole("alert")).toHaveTextContent("Не нашли такого студента");
    expect(answers).toHaveBeenCalledTimes(2);
  });

  it("shows the marks of the last visit at once, with the oldest update, while new ones load", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    const [algebra, aiya] = ANSWER.courses;
    const older = { ...aiya, updatedAt: Date.parse("2026-12-26T09:05:00Z") };
    respond(200, { ...ANSWER, courses: [algebra, older] });
    const first = renderGrades();
    await updated();
    first.unmount();

    const answer = Promise.withResolvers<Response>();
    answers.mockReturnValueOnce(answer.promise);
    renderGrades();
    expect(screen.getByRole("region", { name: "Алгебра" })).toBeVisible();
    expect(screen.getByText(/^Обновлено 26 декабря.*12:05$/u)).toBeVisible();
    expect(screen.getByText("Обновляем оценки")).toBeInTheDocument();
    answer.resolve(Response.json(ANSWER));
    expect(await screen.findByText(/^Обновлено 26 декабря.*13:00$/u)).toBeVisible();
    await updated();
    act(() => {
      saveStudent({ group: "БПИ262", name: "Примеров Афанасий" });
    });
    expect(localStorage.getItem("hse_grades_marks")).toBeNull();
  });

  it("says that there is no network", async () => {
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    onlineManager.setOnline(false);
    renderGrades();
    expect(await screen.findByText(/^Нет сети/u)).toBeVisible();
    respond(200, ANSWER);
    act(() => {
      onlineManager.setOnline(true);
    });
    expect(await screen.findByRole("region", { name: "Алгебра" })).toBeVisible();
  });

  it("asks for the group instead of sending the form without it", () => {
    renderGrades();
    fireEvent.change(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" }), {
      target: { value: "Примеров Афанасий" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Показать оценки" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Выбери группу.");
    expect(groupField()).toHaveFocus();
    expect(answers).not.toHaveBeenCalled();
    fireEvent.click(groupField());
    fireEvent.click(screen.getByRole("option", { name: "БПИ262" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(groupField()).toHaveTextContent("БПИ262");
  });

  it("picks the group with the keyboard, both closed and open, by arrows and last digits", () => {
    renderGrades();
    groupField().focus();
    press("End");
    expect(groupField()).toHaveTextContent("БПИ2610");
    press("Home");
    expect(groupField()).toHaveTextContent("БПИ261");
    press("3");
    expect(groupField()).toHaveTextContent("БПИ263");
    // Accumulated «17» matches nothing and leaves БПИ261; a blur starts a fresh search so «3» finds БПИ263.
    press("Home");
    press("1");
    expect(groupField()).toHaveTextContent("БПИ261");
    press("7");
    expect(groupField()).toHaveTextContent("БПИ261");
    fireEvent.blur(groupField());
    groupField().focus();
    press("3");
    expect(groupField()).toHaveTextContent("БПИ263");
    press("Home");
    press("1");
    expect(groupField()).toHaveTextContent("БПИ261");
    press("0");
    expect(groupField()).toHaveTextContent("БПИ2610");

    press("Home");
    press("ArrowDown", { altKey: true });
    expect(screen.getByRole("option", { name: "БПИ261" })).toHaveFocus();
    press("ArrowDown");
    expect(screen.getByRole("option", { name: "БПИ262" })).toHaveFocus();
    // Typing «17» accumulates instead of jumping to БПИ267; Home resets and «10» moves to БПИ2610.
    press("1");
    expect(screen.getByRole("option", { name: "БПИ261" })).toHaveFocus();
    press("7");
    expect(screen.getByRole("option", { name: "БПИ261" })).toHaveFocus();
    press("Home");
    press("1");
    expect(screen.getByRole("option", { name: "БПИ261" })).toHaveFocus();
    press("0");
    expect(screen.getByRole("option", { name: "БПИ2610" })).toHaveFocus();
    // Another key starts the search anew: «107» would find nothing.
    press("Home");
    press("7");
    expect(screen.getByRole("option", { name: "БПИ267" })).toHaveFocus();
    press("Enter");
    expect(groupField()).toHaveTextContent("БПИ267");
    // Reopening after picking with the mouse starts the typed search anew.
    fireEvent.click(screen.getByText("Группа"));
    press("1");
    fireEvent.click(screen.getByRole("option", { name: "БПИ261" }));
    fireEvent.click(groupField());
    press("5");
    expect(screen.getByRole("option", { name: "БПИ265" })).toHaveFocus();
  });

  it("keeps a remembered group off the list selectable and submittable", async () => {
    saveStudent({ group: "БПИ259", name: "Примеров Афанасий" });
    respond(200, ANSWER);
    renderGrades();
    expect(await screen.findByText("Афанасий Примеров, БПИ259")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Изменить" }));
    expect(groupField()).toHaveTextContent("БПИ259");
    fireEvent.click(groupField());
    expect(screen.getByRole("option", { name: "БПИ259" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("option", { name: "БПИ259" }));
    respond(200, ANSWER);
    fireEvent.click(screen.getByRole("button", { name: "Показать оценки" }));
    await waitFor(() => {
      expect(answers).toHaveBeenCalledTimes(2);
    });
    expect(sent(1)).toMatchObject({ group: "БПИ259", name: "Примеров Афанасий" });
  });

  it("keeps an unknown student in the form, unremembered, with the reason beside it", async () => {
    respond(404, { code: "student_not_found", message: "Не нашли такого студента в этой группе." });
    renderGrades();
    submit("Другой Олег", "БПИ263");
    // Neither a code nor a status: they say nothing new.
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Не нашли такого студента в этой группе\.$/u,
    );
    expect(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" })).toHaveValue(
      "Другой Олег",
    );
    expect(groupField()).toHaveTextContent("БПИ263");
    expect(localStorage.getItem("hse_grades_student")).toBeNull();

    respond(500, {});
    submit("Примеров Афанасий", "БПИ261");
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("HTTP 500");
    });
    respond(200, ANSWER);
    fireEvent.click(screen.getByRole("button", { name: "Показать оценки" }));
    expect(await screen.findByRole("region", { name: "Алгебра" })).toBeVisible();
  });

  it("returns to the form when the sheets no longer know a remembered student", async () => {
    saveStudent({ group: "БПИ2610", name: "Примеров Афанасий" });
    respond(404, { code: "student_not_found", message: "Не нашли такого студента в этой группе." });
    renderGrades();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не нашли такого студента в этой группе.",
    );
    expect(groupField()).toHaveTextContent("БПИ2610");
    fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Фамилия, имя и отчество" })).toHaveFocus();
  });

  it("does not remember a student whose marks come after signing out", async () => {
    saveStudent({ group: "БПИ2610", name: "Примеров Афанасий" });
    respond(404, { code: "student_not_found", message: "Не нашли такого студента в этой группе." });
    renderGrades();
    await screen.findByRole("alert");
    const answer = Promise.withResolvers<Response>();
    answers.mockReturnValueOnce(answer.promise);
    submit("Примеров Афанасий", "БПИ261");
    await waitFor(() => {
      expect(answers).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
    await act(async () => {
      answer.resolve(Response.json(ANSWER));
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
    expect(screen.getByRole("button", { name: "Показать оценки" })).toBeVisible();
  });
});
