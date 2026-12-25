import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import type { PrepEntry } from "#web/domain/schemas.ts";

import { PrepRow } from "#web/features/course/prep-row.tsx";

const dated = (id: string, date: string): PrepEntry => ({
  activeUntil: date,
  cheatsheets: [],
  date,
  highlightFrom: "2026-01-01",
  id,
  title: "",
});

const TODAY = "2026-11-30";

const show = (preps: readonly PrepEntry[]) =>
  render(
    <MemoryRouter>
      <PrepRow course="calculus" preps={preps} today={TODAY} />
    </MemoryRouter>,
  );

it("hides a past quiz but keeps it out of the way of the other preps", () => {
  show([dated("quiz_limits", "2026-11-10"), dated("kr1", "2026-10-22")]);
  expect(screen.queryByRole("link", { name: /Квиз/u })).toBeNull();
  expect(screen.getByRole("link", { name: "КР-1" })).toHaveClass("text-muted");
});

it("keeps an upcoming quiz", () => {
  show([dated("quiz_limits", "2026-12-05")]);
  expect(screen.getByRole("link", { name: /Квиз/u })).toHaveAttribute(
    "href",
    "/calculus/quiz_limits/",
  );
});

it("renders nothing when only past quizzes are left", () => {
  const view = show([dated("quiz_limits", "2026-11-10")]);
  expect(view.container).toBeEmptyDOMElement();
});

it("hides an archived test but keeps the current ones", () => {
  show([{ ...dated("kr1", "2026-12-20"), archived: true }, dated("kr2", "2026-12-21")]);
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: /КР-2/u })).toBeInTheDocument();
});

it("names the module while the day is not announced", () => {
  show([
    dated("kr2", "2026-12-19"),
    { cheatsheets: [], id: "colloq1", title: "", when: "модуль 3" },
  ]);
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toStrictEqual([
    "КР-2 ·\u{A0}19.12",
    "Коллоквиум 1 ·\u{A0}модуль 3",
  ]);
});
