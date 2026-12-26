import { fireEvent, screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Curriculum } from "#web/domain/curriculum.ts";
import type { LectureEntry } from "#web/domain/schemas.ts";

import { curriculumQuery } from "#web/api/queries.ts";
import { Component as CoursePage } from "#web/features/course/page.tsx";

import { SAMPLE } from "../../support/curriculum-fixture.ts";
import { renderWithApp } from "../../support/render.tsx";

type Dates = { activeUntil: string; date: string; highlightFrom: string };

const prep = (id: string, dates: Dates) => ({ ...dates, cheatsheets: [], id, title: "" });

const LECTURES: LectureEntry[] = [
  {
    date: "2026-10-16",
    lecture: 7,
    synced: ["lecture"],
    title: "Предел функции",
    weekId: "07_oct16_limits",
  },
  {
    date: "2026-10-23",
    lecture: 8,
    synced: [],
    title: "Непрерывность",
    weekId: "08_oct23_continuity",
  },
  {
    date: "2026-10-30",
    lecture: 9,
    synced: [],
    title: "Производная",
    weekId: "09_oct30_derivative",
  },
];

const PREPS = [
  prep("kr1", { activeUntil: "2026-10-23", date: "2026-10-22", highlightFrom: "2026-10-08" }),
  prep("colloq1", { activeUntil: "2026-12-30", date: "2026-11-02", highlightFrom: "2026-12-07" }),
  prep("kr2", { activeUntil: "2026-12-10", date: "2026-12-10", highlightFrom: "2026-11-26" }),
  // not announced yet: no day at all
  { cheatsheets: [], id: "kr3", title: "" },
];

/** The plan of algebra, its lecture counts included, given to the course of the tests. */
const PLAN: Curriculum = {
  ...SAMPLE,
  disciplines: SAMPLE.disciplines.map((row) =>
    row.id === "algebra" ? { ...row, id: "calculus" } : row,
  ),
};

/** The calculus page on a given Moscow day. */
const calculusOn = (
  day: string,
  { curriculum, lectures = LECTURES }: { curriculum?: Curriculum; lectures?: LectureEntry[] } = {},
) => {
  vi.useFakeTimers({ now: new Date(`${day}T12:00:00+03:00`), toFake: ["Date"] });
  return renderWithApp(
    <Routes>
      <Route element={<CoursePage />} path=":course" />
    </Routes>,
    {
      route: "/calculus",
      catalog: {
        lectures: { calculus: lectures },
        legal: { documents: [], groups: [] },
        preps: { calculus: PREPS },
        programs: [],
      },
      data: curriculum === undefined ? [] : [[curriculumQuery.queryKey, curriculum]],
    },
  );
};

const navLinks = (name: string) =>
  within(screen.getByRole("navigation", { name }))
    .getAllByRole("link")
    .map((link) => link.textContent);

/** The page has two such blocks, for the side column and for the end of a phone's page: CSS shows one. */
const sourcesBlock = () => {
  const [block, ...rest] = screen.getAllByRole("region", { name: "Источники" });
  if (block === undefined) {
    throw new Error("no sources");
  }
  expect(rest.map((other) => other.textContent)).toStrictEqual([block.textContent]);
  return within(block);
};

const page = (programs: readonly string[]) => {
  renderWithApp(
    <Routes>
      <Route element={<CoursePage />} path=":course" />
    </Routes>,
    {
      route: "/discrete",
      catalog: {
        lectures: { discrete: [] },
        legal: { documents: [], groups: [] },
        preps: {},
        programs: [...programs],
      },
    },
  );
};

const modules = () =>
  screen.getAllByRole<HTMLDetailsElement>("group").map((item) => ({
    open: item.open,
    text: item.querySelector("summary")?.textContent,
  }));
const summary = (name: RegExp) => {
  const found = screen.getByRole("heading", { level: 3, name }).closest("summary");
  if (found === null) {
    throw new Error(`no summary of ${String(name)}`);
  }
  return found;
};

describe("course page", () => {
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it("marks only the synced lectures with a check", () => {
    calculusOn("2026-10-20");
    const hint = /Содержание совпадает с реальной лекцией/;
    const marked = screen
      .getAllByRole("row")
      .filter((row) => within(row).queryByText(hint) !== null)
      .map((row) => within(row).getByRole("link", { name: /Предел|Непрерывность|Производная/ }));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent(/^Предел функции/);
  });

  it("opens the check hint independently of the lecture link and dismisses it", () => {
    calculusOn("2026-10-20");
    const button = screen.getByRole("button", { name: /Содержание совпадает/ });
    expect(button.closest("a")).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole("tooltip")).toHaveTextContent("лекцией этого года");
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("makes the whole row open the lecture, keeping the PDF link apart", () => {
    calculusOn("2026-10-20");
    const row = screen.getByRole("row", { name: /Непрерывность/ });
    const title = within(row).getByRole("link", { name: "Непрерывность" });
    for (const cell of row.querySelectorAll("td:not(:has([download]))")) {
      expect(cell).toHaveClass("relative");
      expect(cell.querySelector("a")).toHaveAttribute("href", title.getAttribute("href"));
    }
    expect(title).toHaveClass("absolute", "inset-0");
    expect(title).toHaveAttribute("href", "/calculus/08_oct23_continuity/");
    const pdf = within(row).getByRole("link", { name: "PDF" });
    expect(pdf).toHaveAttribute("download");
    expect(within(row).getAllByRole("link")).toHaveLength(2);
  });

  it("lists course sources directly beneath their heading", () => {
    page([]);
    const heading = sourcesBlock().getByRole("heading", { name: "Источники" });
    expect(heading.nextElementSibling?.tagName).toBe("UL");
  });

  it("links the syllabus of the course next to the theory", () => {
    page(["discrete"]);
    expect(screen.getByRole("link", { name: "ПУД" })).toHaveAttribute(
      "href",
      "/programs/discrete/",
    );
    expect(screen.getByRole("link", { name: "Теория" })).toBeInTheDocument();
  });

  it("has no syllabus link when the course has no syllabus", () => {
    page(["algebra"]);
    expect(screen.queryByRole("link", { name: "ПУД" })).toBeNull();
  });

  it("puts the latest lecture with its day first, then the course documents", () => {
    calculusOn("2026-10-26");
    expect(screen.getByRole("link", { name: /Читать лекцию 8/u })).toHaveAttribute(
      "href",
      "/calculus/08_oct23_continuity/",
    );
    const buttons = screen.getAllByRole("link", { name: /Читать лекцию|Теория/u });
    expect(buttons.map((link) => link.textContent)).toStrictEqual([
      "Читать лекцию 8 ·\u{A0}23 октября",
      "Теория",
    ]);
    expect(navLinks("Материалы")).toStrictEqual(["Теория"]);
  });

  it("lists the preps in the order of their events, each styled by its state", () => {
    calculusOn("2026-10-26");
    expect(navLinks("Подготовка")).toStrictEqual([
      "КР-1",
      "Коллоквиум 1 ·\u{A0}02.11–30.12",
      "КР-2 ·\u{A0}10.12",
      "КР-3",
    ]);
    expect(screen.getByRole("link", { name: "КР-1" })).toHaveClass("text-muted");
    expect(screen.getByRole("link", { name: "КР-1" })).toHaveAttribute("href", "/calculus/kr1/");
    expect(screen.getByRole("link", { name: /Коллоквиум 1/u })).not.toHaveClass("bg-org-fill");
    // a prep without a day: neutral, not muted like a past one
    expect(screen.getByRole("link", { name: "КР-3" })).not.toHaveClass("bg-org-fill");
    expect(screen.getByRole("link", { name: "КР-3" })).not.toHaveClass("text-muted");
  });

  it("keeps the order of the events and accents those near the event", () => {
    calculusOn("2026-12-08");
    expect(navLinks("Подготовка")).toStrictEqual([
      "КР-1",
      "Коллоквиум 1 ·\u{A0}02.11–30.12",
      "КР-2 ·\u{A0}10.12",
      "КР-3",
    ]);
    expect(screen.getByRole("link", { name: /КР-2/u })).toHaveClass("bg-org-fill");
    expect(screen.getByRole("link", { name: /Коллоквиум 1/u })).toHaveClass("bg-org-fill");
  });

  it("lists the sources of the course, the public ones linked", () => {
    page([]);
    const sources = sourcesBlock();
    expect(sources.getByRole("link", { name: "Elements of Discrete Mathematics" })).toHaveAttribute(
      "href",
      "https://drive.google.com/file/d/1YFYHP3oHlv6zPI6d0k96Intjyu0qZpus/view",
    );
    expect(sources.getByText("КР-1 2025/26")).not.toHaveAttribute("href");
  });

  it("links no closed chat among the sources", () => {
    calculusOn("2026-10-26");
    const links = sourcesBlock().getAllByRole("link");
    expect(
      links.map((link) => link.getAttribute("href") ?? "").filter((href) => href.includes("t.me/")),
    ).toStrictEqual([]);
  });

  it("opens a course the build has no lectures for", () => {
    renderWithApp(
      <Routes>
        <Route element={<CoursePage />} path=":course" />
      </Routes>,
      {
        route: "/cpp",
        catalog: {
          lectures: {},
          legal: { documents: [], groups: [] },
          preps: {},
          programs: [],
        },
      },
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("C++");
  });

  it("drops the prep row of a course without preps", () => {
    page([]);
    expect(screen.queryByRole("navigation", { name: "Подготовка" })).toBeNull();
  });

  describe("lectures by module", () => {
    const lectures: LectureEntry[] = [
      ...LECTURES,
      { date: "2026-11-06", lecture: 10, synced: [], title: "Дифференциал", weekId: "10_nov06_d" },
    ];

    it("opens only the module of today", () => {
      calculusOn("2026-11-20", { curriculum: PLAN, lectures });
      expect(modules()).toStrictEqual([
        { open: false, text: "Модуль 11 сентября – 25 октября" },
        { open: true, text: "Модуль 2Прошло 1 из 7 лекций" },
      ]);
      expect(screen.getByText("Прошло 1 из 7 лекций")).toHaveClass("text-ink");
      expect(screen.getByText("1 сентября – 25 октября")).toHaveClass("text-muted");
      const steps = [...screen.getByTestId("module-progress").children];
      expect(steps.map((step) => step.classList.contains("bg-def"))).toStrictEqual([
        true,
        ...Array.from({ length: 6 }, () => false),
      ]);
    });

    it("shows the dates of the current module while the number of its lectures is not set", () => {
      calculusOn("2026-11-20", { curriculum: SAMPLE, lectures });
      expect(modules()[1]?.text).toBe("Модуль 25 ноября – 20 декабря");
      expect(screen.queryByTestId("module-progress")).toBeNull();
    });

    it("remembers what the reader opened for the way back from a lecture", () => {
      const first = calculusOn("2026-11-20", { curriculum: SAMPLE, lectures });
      fireEvent.click(summary(/Модуль 1/u));
      fireEvent.click(summary(/Модуль 2/u));
      for (const item of screen.getAllByRole("group")) {
        fireEvent(item, new Event("toggle"));
      }
      expect(modules().map((item) => item.open)).toStrictEqual([true, false]);
      first.unmount();
      calculusOn("2026-11-20", { curriculum: SAMPLE, lectures });
      expect(modules().map((item) => item.open)).toStrictEqual([true, false]);
    });

    it("does not take the first showing for the reader's choice", () => {
      const first = calculusOn("2026-10-20", { curriculum: SAMPLE, lectures });
      for (const item of screen.getAllByRole("group")) {
        fireEvent(item, new Event("toggle"));
      }
      first.unmount();
      calculusOn("2026-11-20", { curriculum: SAMPLE, lectures });
      expect(modules().map((item) => item.open)).toStrictEqual([false, true]);
    });

    it("starts a new module with its own lectures, whatever was closed in the previous one", () => {
      const first = calculusOn("2026-10-20", { curriculum: SAMPLE, lectures });
      fireEvent.click(summary(/Модуль 1/u));
      for (const item of screen.getAllByRole("group")) {
        fireEvent(item, new Event("toggle"));
      }
      expect(modules().map((item) => item.open)).toStrictEqual([false, false]);
      first.unmount();
      calculusOn("2026-11-20", { curriculum: SAMPLE, lectures });
      expect(modules().map((item) => item.open)).toStrictEqual([false, true]);
    });

    it("shows one plain list without the study plan", () => {
      calculusOn("2026-11-20", { lectures });
      expect(screen.queryAllByRole("group")).toHaveLength(0);
      expect(screen.getAllByRole("row")).toHaveLength(lectures.length + 1);
    });
  });
});
