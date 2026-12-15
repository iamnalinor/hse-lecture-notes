import { expect, it } from "vitest";

import { hasAnswerQuote } from "#web/shared/chat/messages/answer-quote.ts";
import { rangeToTeX } from "#web/shared/chat/selection/quote-range.ts";

it("keeps the selected text across adjacent table cells", () => {
  const table = document.createElement("table");
  const row = table.insertRow();
  row.insertCell().textContent = "Сумма";
  row.insertCell().textContent = "Разность";
  const range = document.createRange();
  range.selectNodeContents(row);
  const quote = rangeToTeX(range);
  const answer = "| Операция | Результат |\n| --- | --- |\n| Сумма | Разность |";

  expect(quote).toBe("СуммаРазность");
  expect(hasAnswerQuote(answer, quote)).toBe(true);
});

it("requires a quoted link label to stay visible", () => {
  expect(hasAnswerQuote("См. [формула](#формула).", "формула")).toBe(true);
  expect(hasAnswerQuote("См. [пример](#формула).", "формула")).toBe(false);
});

it.each(["", "**"])(
  "finds a selection across an external link and the surrounding text (emphasis: %s)",
  (mark) => {
    const answer = `Вот ${mark}[график](https://example.test/graph_(parabola))${mark}. Дальше пояснение.`;
    expect(hasAnswerQuote(answer, "Вот график. Дальше")).toBe(true);
  },
);

it("keeps rendered math inside emphasis and code as displayed", () => {
  const answer = "**Итак \\( x+1 \\)** готово. Код `\\(y\\)`";
  expect(hasAnswerQuote(answer, "Итак $x+1$ готово.")).toBe(true);
  expect(hasAnswerQuote(answer, "Код \\(y\\)")).toBe(true);
  expect(hasAnswerQuote(answer, "Код $y$")).toBe(false);
});

it("validates selections that start outside a Markdown quote and span its paragraphs", () => {
  const answer = "В ответе:\n> **Да**, $a > b$.\n>\n> См. [лекцию](#лекция).\nИтог.";
  expect(hasAnswerQuote(answer, "В ответе: Да, $a > b$. См. лекцию. Итог.")).toBe(true);
  expect(hasAnswerQuote(answer, "В ответе: > Да")).toBe(false);
});
