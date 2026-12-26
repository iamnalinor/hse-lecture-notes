import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TicketBank } from "#web/domain/schemas.ts";

import { TicketGenerator } from "#web/features/prep/tickets/generator.tsx";
import { QuestionList } from "#web/features/prep/tickets/question-list.tsx";

import { renderWithApp } from "../../../support/render.tsx";

const LECTURE = "04_sep23_determinant_properties";

const BANK: TicketBank = {
  about: "Набор для тренировки: теорема и формулировка.",
  lists: {},
  questions: [
    {
      answer: "",
      solution: "",
      id: "laplace",
      kind: "proof",
      refs: [
        { doc: LECTURE, id: "thm:lec04:laplace" },
        { doc: "colloq1", id: "rem:colloq1:proof-laplace" },
      ],
      text: String.raw`<p>Теорема <span class="math inline">\det A</span> Лапласа.</p>`,
      topic: "det",
    },
    {
      answer: "<p>Свой ответ: транспонирование.</p>",
      solution: "",
      id: "transpose",
      kind: "definition",
      refs: [{ doc: LECTURE, id: "thm:lec04:laplace" }],
      text: "<p>Что такое транспонирование?</p>",
      topic: "matrix",
    },
  ],
  ticket: [
    {
      count: 1,
      joint: false,
      kind: "proof",
      points: "2 балла",
      proofs: true,
      title: "Теорема с доказательством",
    },
    {
      count: 1,
      joint: false,
      kind: "definition",
      points: "0,5 балла",
      proofs: false,
      title: "Формулировка",
    },
  ],
  topics: { det: "Определитель", matrix: "Матрицы" },
  topicSections: true,
};

/** An exam bank: theory, problems with walkthroughs and topics that are not page sections. */
const EXAM_BANK: TicketBank = {
  about: "Тренировочные варианты.",
  lists: {},
  questions: [
    {
      answer: "<p>Ответ про Виета.</p>",
      id: "vieta",
      kind: "definition",
      refs: [{ doc: LECTURE, id: "thm:lec04:laplace" }],
      solution: "",
      text: "<p>Формулы Виета</p>",
      topic: "poly",
    },
    {
      answer: "<p>Ответ про моноид.</p>",
      id: "monoid",
      kind: "definition",
      refs: [],
      solution: "",
      text: "<p>Моноид</p>",
      topic: "maps",
    },
    {
      answer: "<p>Идея: столбцы.</p>",
      id: "slau-2025",
      kind: "slau",
      refs: [{ doc: LECTURE, id: "thm:lec04:laplace" }],
      solution: "<p>Подробный разбор столбцов.</p>",
      text: "<p>Система 2024/25</p>",
      topic: "slau",
    },
    {
      answer: "<p>Идея: строки.</p>",
      id: "slau-2024",
      kind: "slau",
      refs: [],
      solution: "<p>Подробный разбор строк.</p>",
      text: "<p>Система 2023/24</p>",
      topic: "slau",
    },
  ],
  ticket: [
    { count: 2, joint: true, kind: "definition", points: "", proofs: false, title: "Определения" },
    { count: 1, joint: false, kind: "slau", points: "", proofs: false, title: "Система" },
  ],
  topics: { maps: "Отображения", poly: "Многочлены", slau: "СЛАУ" },
  topicSections: false,
};

it("renders formulas in topic titles", async () => {
  const bank = { ...BANK, topics: { det: "Определитель $\\det A$", matrix: "Матрицы" } };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(bank));
  renderWithApp(<TicketGenerator course="algebra" prepId="colloq1" />, {
    route: "/algebra/colloq1",
  });
  expect(await screen.findByText("Темы: все 2")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Определитель/u }).querySelector(".katex"),
  ).not.toBeNull();
  expect(screen.getByRole("button", { name: /Определитель/u })).not.toHaveTextContent("$");
});

const LECTURE_FRAGMENT = `<p>до</p>
<div id="thm:lec04:laplace" class="nb nb-theorem nb-style-theorem" data-type="theorem" data-number="4.3">
  <div class="nb-head"><span class="nb-name">Теорема 4.3 (разложение Лапласа)</span></div>
  <div class="nb-body"><p>Определитель равен сумме по строке.</p></div>
</div>
<p>Перед доказательством — пара слов.</p>
<div class="nb-proof"><p><em>Доказательство.</em> Индукция по n.</p></div>`;

const PREP_FRAGMENT = `<div id="rem:colloq1:proof-laplace" class="nb nb-remark nb-style-remark" data-type="remark" data-number="7">
  <div class="nb-head"><span class="nb-name">Замечание 7 (ход доказательства)</span></div>
  <div class="nb-body"><p>Индукция по порядку.</p></div>
</div>`;

const FILES: Readonly<Record<string, string>> = {
  [`algebra/${LECTURE}/fragment.html`]: LECTURE_FRAGMENT,
  "algebra/colloq1/bank.json": JSON.stringify(BANK),
  "algebra/colloq1/fragment.html": PREP_FRAGMENT,
  "algebra/exam1/bank.json": JSON.stringify({ ...EXAM_BANK, topic_sections: false }),
  "algebra/kr1/bank.json": JSON.stringify(BANK),
  "algebra/kr1/fragment.html": "",
};

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const body = FILES[(input as string).replace(/^.*\/data\//u, "")];
    return Promise.resolve(
      body === undefined ? new Response("", { status: 404 }) : new Response(body),
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const view = () =>
  renderWithApp(<TicketGenerator course="algebra" prepId="colloq1" />, {
    route: "/algebra/colloq1",
  });

const newTicket = async () => {
  await vi.waitFor(() => {
    expect(screen.getByRole("button", { name: "Сгенерировать" })).toBeEnabled();
  });
  await userEvent.click(screen.getByRole("button", { name: "Сгенерировать" }));
};

describe("TicketGenerator", () => {
  it("draws a ticket only on «Сгенерировать», in the format of the bank", async () => {
    view();
    expect(
      await screen.findByText("Набор для тренировки: теорема и формулировка."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).toBeNull();

    await newTicket();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/^1\.Теорема/u);
    expect(items[1]).toHaveTextContent(/^2\.Что такое транспонирование/u);
    expect(screen.getByText("Теорема с доказательством")).toBeInTheDocument();
    expect(screen.getByText("2 балла")).toBeInTheDocument();
    expect(document.querySelector(".katex")).not.toBeNull();
  });

  it("scrolls the new ticket into view and moves focus to its heading", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    view();
    await newTicket();
    const heading = screen.getByRole("heading", { name: "Вариант 1" });
    expect(heading).toHaveFocus();
    expect(scroll).toHaveBeenLastCalledWith({ behavior: "smooth", block: "start" });
    await newTicket();
    expect(screen.getByRole("heading", { name: "Вариант 2" })).toHaveFocus();
  });

  it("scrolls without animation under prefers-reduced-motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    view();
    await newTicket();
    expect(scroll).toHaveBeenLastCalledWith({ behavior: "instant", block: "start" });
    vi.unstubAllGlobals();
  });

  it("draws only from the chosen topics, and «Сбросить все» leaves nothing to draw", async () => {
    view();
    expect(await screen.findByText("Темы: все 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Определитель" }));
    expect(screen.getByRole("button", { name: "Определитель" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("Темы: 1 из 2")).toBeInTheDocument();
    await newTicket();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("Теорема с доказательством")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Сбросить все" }));
    expect(screen.getByRole("button", { name: "Сгенерировать" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Сгенерировать" })).toHaveAccessibleDescription(
      "Выбери хотя бы одну тему.",
    );
  });

  it("keeps the chosen topics after a reload", async () => {
    const first = view();
    expect(await screen.findByText("Темы: все 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Матрицы" }));
    first.unmount();
    view();
    expect(await screen.findByText("Темы: 1 из 2")).toBeInTheDocument();
  });

  it("links each question to its section of the page", async () => {
    view();
    await newTicket();
    expect(screen.getByRole("link", { name: "К разделу «Определитель»" })).toHaveAttribute(
      "href",
      "/algebra/colloq1#sec:colloq1:det",
    );
  });

  it("writes the answer out as one text", async () => {
    view();
    await newTicket();
    const [proof] = screen.getAllByRole("listitem");
    if (proof === undefined) {
      throw new Error("no question");
    }
    expect(within(proof).queryByText("Определитель равен сумме по строке.")).toBeNull();

    await userEvent.click(within(proof).getByRole("button", { name: "Ответ на вопрос 1" }));
    expect(await within(proof).findByText("Определитель равен сумме по строке.")).toBeVisible();
    expect(within(proof).getByText("Индукция по порядку.")).toBeVisible();
    // no cards and no links to the sources
    expect(within(proof).queryByText(/Теорема 4\.3/u)).toBeNull();
    expect(proof.querySelector(".nb")).toBeNull();
    expect(within(proof).queryByRole("link", { name: /Замечание 7/u })).toBeNull();
    expect(document.querySelector('[id="thm:lec04:laplace"]')).toBeNull();
    // the page outlines the proof, so the lecture's own proof is not shown a second time
    expect(within(proof).queryByText(/Индукция по n/u)).toBeNull();
    expect(within(proof).queryByText(/пара слов/u)).toBeNull();
  });

  it("shows an own answer, and a new ticket starts with answers closed", async () => {
    view();
    await newTicket();
    const definition = screen.getAllByRole("listitem")[1];
    if (definition === undefined) {
      throw new Error("no question");
    }
    await userEvent.click(within(definition).getByRole("button", { name: "Ответ на вопрос 2" }));
    expect(within(definition).getByText("Свой ответ: транспонирование.")).toBeVisible();
    // a formulation question: the statement only, no proof
    expect(
      await within(definition).findByText("Определитель равен сумме по строке."),
    ).toBeVisible();
    expect(within(definition).queryByText(/Индукция по n/u)).toBeNull();

    await newTicket();
    expect(screen.queryByText("Свой ответ: транспонирование.")).toBeNull();
    const buttons = screen.getAllByRole("button", { name: /^Ответ на вопрос/u });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.getByText("Вариант 2: 2 вопроса")).toBeInTheDocument();
  });
});

const viewExam = () =>
  renderWithApp(<TicketGenerator course="algebra" prepId="exam1" />, { route: "/algebra/exam1" });

const question = async (text: RegExp): Promise<HTMLElement> => {
  const item = (await screen.findAllByRole("listitem")).find((entry) =>
    text.test(entry.textContent),
  );
  if (item === undefined) {
    throw new Error(`no question ${String(text)}`);
  }
  return item;
};

describe("TicketGenerator with problems and theory", () => {
  it("shows the short result of a problem apart from the walkthrough", async () => {
    viewExam();
    await newTicket();
    // two items of one task share its number
    expect(await question(/Моноид/u)).toHaveTextContent(/^1[аб]/u);
    const slau = await question(/Система/u);
    expect(slau).toHaveTextContent(/^2/u);
    await userEvent.click(within(slau).getByRole("button", { name: /^Ответ/u }));
    expect(within(slau).getByText(/Идея:/u)).toBeVisible();
    expect(within(slau).queryByText(/Подробный разбор/u)).toBeNull();
    await userEvent.click(within(slau).getByRole("button", { name: /^Разбор/u }));
    expect(within(slau).getByText(/Подробный разбор/u)).toBeVisible();
  });

  it("gives theory one answer: its own text, then the statement from the lecture", async () => {
    viewExam();
    await newTicket();
    const vieta = await question(/Формулы Виета/u);
    expect(within(vieta).queryByRole("button", { name: /^Разбор/u })).toBeNull();
    expect(screen.queryByRole("link", { name: /К разделу/u })).toBeNull();
    await userEvent.click(within(vieta).getByRole("button", { name: /^Ответ/u }));
    const statement = await within(vieta).findByText(/Определитель равен сумме/u);
    const own = within(vieta).getByText("Ответ про Виета.");
    expect(own.compareDocumentPosition(statement)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("swaps one question for a similar one and leaves the rest open", async () => {
    viewExam();
    await newTicket();
    const vieta = await question(/Формулы Виета/u);
    await userEvent.click(within(vieta).getByRole("button", { name: /^Ответ/u }));
    const slau = await question(/Система/u);
    const isFirst = slau.textContent.includes("2024/25");
    const swap = within(slau).getByRole("button", { name: /^Заменить задачу/u });
    await userEvent.click(swap);
    expect(swap).toHaveFocus();
    expect(screen.getByText("Вопрос 2 заменен")).toBeInTheDocument();
    expect(await question(isFirst ? /Система 2023/u : /Система 2024/u)).toBeInTheDocument();
    expect(await screen.findByText("Ответ про Виета.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Вариант 1" })).toBeVisible();
  });
});

const list = (kind = "definition") =>
  renderWithApp(<QuestionList course="algebra" kind={kind} prepId="exam1" />, {
    route: "/algebra/exam1",
  });

const serve = (bank: object): void => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ ...EXAM_BANK, topic_sections: false, ...bank }),
  );
};

describe("QuestionList", () => {
  it("reads as questions with open answers, without the problems of the bank", async () => {
    list();
    expect(await screen.findByText("Ответ про моноид.")).toBeVisible();
    expect(await question(/Моноид/u)).toHaveTextContent(/^2\./u);
    expect(screen.queryByText(/Система/u)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the order and the numbers of the official lists", async () => {
    const definition = [
      { questions: ["monoid", "vieta"], title: "Модуль 1" },
      { questions: ["vieta"], title: "Модуль 2" },
    ];
    serve({ lists: { definition } });
    list();
    expect(await screen.findByRole("heading", { name: "Модуль 2" })).toBeVisible();
    expect(
      screen.getAllByRole("listitem").map((item) => /^\d\.\D{5}/u.exec(item.textContent)?.[0]),
    ).toStrictEqual(["1.Монои", "2.Форму", "1.Форму"]);
  });

  it("gives a statement with its proof as one answer, without links under it", async () => {
    serve({
      questions: [{ ...EXAM_BANK.questions[2], answer: "", solution: "<p>Доказательство.</p>" }],
    });
    list("slau");
    expect(await screen.findByText("Доказательство.")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
