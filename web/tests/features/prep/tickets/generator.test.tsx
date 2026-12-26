import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";

import type { TicketBank } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { TicketGenerator } from "#web/features/prep/tickets/generator.tsx";
import { QuestionList } from "#web/features/prep/tickets/question-list.tsx";

import { renderWithApp } from "../../../support/render.tsx";

const LECTURE = "04_sep23_determinant_properties";

const BANK: TicketBank = {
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
  topicGroups: [],
  topicSections: true,
};

/** An exam bank: theory, problems with walkthroughs and topics that are not page sections. */
const EXAM_BANK: TicketBank = {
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
  topicGroups: [],
  topicSections: false,
};

const openTopics = async (name: string) => {
  await userEvent.click(await screen.findByRole("button", { name }));
};

it("renders formulas in topic titles", async () => {
  const bank = { ...BANK, topics: { det: "Определитель $\\det A$", matrix: "Матрицы" } };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(bank));
  renderWithApp(<TicketGenerator course="algebra" prepId="colloq1" />, {
    route: "/algebra/colloq1",
  });
  await openTopics("Темы: все 2");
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

/** Files of one test. */
const FILES_OVERRIDE = new Map<string, string>();

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const name = (input as string).replace(/^.*\/data\//u, "");
    const body = FILES_OVERRIDE.get(name) ?? FILES[name];
    return Promise.resolve(
      body === undefined ? new Response("", { status: 404 }) : new Response(body),
    );
  });
});

afterEach(() => {
  FILES_OVERRIDE.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const view = () =>
  renderWithApp(<TicketGenerator course="algebra" prepId="colloq1" />, {
    route: "/algebra/colloq1",
  });

const listTexts = () => screen.getAllByRole("listitem").map((item) => item.textContent);

const newTicket = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Сгенерировать" }));
};

describe("TicketGenerator", () => {
  it("opens with a ticket in the format of the bank, after a placeholder", async () => {
    view();
    expect(screen.getByRole("status", { name: "Загрузка вопросов" })).toBeInTheDocument();
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/^1\.Теорема/u);
    expect(items[1]).toHaveTextContent(/^2\.Что такое транспонирование/u);
    expect(screen.getByText("Теорема с доказательством")).toBeInTheDocument();
    expect(screen.getByText("2 балла")).toBeInTheDocument();
    expect(document.querySelector(".katex")).not.toBeNull();
  });

  it("replaces the ticket in place: no scrolling, the focus stays on the button", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const { container } = view();
    await screen.findAllByRole("listitem");
    expect(container.querySelector("[data-fade-in]")).toBeNull();
    await newTicket();
    expect(container.querySelector("[data-fade-in]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Сгенерировать" })).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("shows the same ticket after a visit to another page", () => {
    const [vieta] = EXAM_BANK.questions;
    if (vieta === undefined) {
      throw new Error("no question");
    }
    const bank: TicketBank = {
      ...EXAM_BANK,
      questions: Array.from({ length: 200 }, (_, index) => ({
        ...vieta,
        id: `q${String(index)}`,
        text: `<p>Вопрос ${String(index)}</p>`,
      })),
    };
    const visit = () =>
      renderWithApp(<TicketGenerator course="algebra" prepId="exam1" />, {
        data: [[ticketBankQuery("algebra", "exam1").queryKey, bank]],
        route: "/algebra/exam1",
      });
    const { unmount } = visit();
    const before = listTexts();
    unmount();
    visit();
    expect(listTexts()).toStrictEqual(before);
  });

  it("keeps the opened answers for the way back and closes them in a new ticket", async () => {
    const data = [[ticketBankQuery("algebra", "exam1").queryKey, EXAM_BANK]] as const;
    const visit = () =>
      renderWithApp(<TicketGenerator course="algebra" prepId="exam1" />, {
        data,
        route: "/algebra/exam1",
      });
    const first = visit();
    await userEvent.click(screen.getByRole("button", { name: "Разбор вопроса 2" }));
    first.unmount();
    visit();
    expect(screen.getByRole("button", { name: "Разбор вопроса 2" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Ответ на вопрос 2" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await newTicket();
    expect(screen.getByRole("button", { name: "Разбор вопроса 2" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("draws only from the chosen topics, and «Сбросить все» leaves nothing to draw", async () => {
    const first = view();
    await openTopics("Темы: все 2");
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
    first.unmount();
    view();
    await openTopics("Темы: 0 из 2");
    expect(screen.queryByRole("listitem")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Определитель" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("turns a group of topics on and off, and shows a part of it", async () => {
    serve({
      topic_groups: [
        { title: "Алгебра", topics: ["poly", "slau"] },
        { title: "Отображения и операции", topics: ["maps"] },
      ],
    });
    viewExam();
    const group = await screen.findByRole("button", { name: "Алгебра" });
    expect(group).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(group);
    expect(group).toHaveAttribute("aria-pressed", "false");
    await newTicket();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(await question(/Моноид/u)).toBeVisible();

    await openTopics("По темам");
    await userEvent.click(screen.getByRole("button", { name: "СЛАУ" }));
    expect(screen.getByRole("button", { name: "Алгебра 1 из 2" })).toHaveAttribute(
      "aria-pressed",
      "mixed",
    );
  });

  it("keeps the chosen topics after a reload", async () => {
    const first = view();
    await openTopics("Темы: все 2");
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
    expect(screen.getByText("Новый вариант: 2 вопроса")).toBeInTheDocument();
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
    const swapped = await question(isFirst ? /Система 2023/u : /Система 2024/u);
    const text = swapped.querySelector("[data-fade-in]");
    assert(text !== null);
    // jsdom has no `animation` style, so React listens to the prefixed event.
    fireEvent(text, new Event("webkitAnimationEnd", { bubbles: true }));
    // Under a hidden tab the mark would start the fade again.
    expect(text).not.toHaveAttribute("data-fade-in");
    expect(vieta.querySelector("[data-fade-in]")).toBeNull();
    expect(await screen.findByText("Ответ про Виета.")).toBeVisible();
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

/** Rows wait for an observer that never reports them near the screen. */
const keepRowsWaiting = (): void => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = vi.fn<() => void>();
      observe = vi.fn<() => void>();
      unobserve = vi.fn<() => void>();
    },
  );
};

it("says why the bank of questions did not load", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 503 }));
  renderWithApp(<TicketGenerator course="algebra" prepId="exam1" />, { route: "/algebra/exam1" });
  expect(await screen.findByRole("alert")).toHaveTextContent(/HTTP 503/u);
});

describe("QuestionList", () => {
  it("has the words of the lecture blocks in a row that is not typeset yet", async () => {
    keepRowsWaiting();
    const [vieta] = EXAM_BANK.questions;
    const questions = Array.from({ length: 4 }, (_, index) => ({
      ...vieta,
      answer: "",
      id: `q${String(index)}`,
    }));
    FILES_OVERRIDE.set(
      "algebra/exam1/bank.json",
      JSON.stringify({ ...EXAM_BANK, questions, topic_sections: false }),
    );
    list();
    const rows = await screen.findAllByRole("listitem");
    expect(rows[3]).toHaveAttribute("aria-busy", "true");
    await waitFor(() => {
      expect(rows[3]).toHaveTextContent("Определитель равен сумме по строке.");
    });
  });

  it("typesets every row where the browser cannot watch them", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const [vieta] = EXAM_BANK.questions;
    const questions = Array.from({ length: 6 }, (_, index) => ({
      ...vieta,
      id: `q${String(index)}`,
    }));
    FILES_OVERRIDE.set(
      "algebra/exam1/bank.json",
      JSON.stringify({ ...EXAM_BANK, questions, topic_sections: false }),
    );
    list();
    const rows = await screen.findAllByRole("listitem");
    expect(rows.filter((row) => row.ariaBusy === "true")).toHaveLength(0);
    expect(rows).toHaveLength(6);
  });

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
