import { expect, it } from "vitest";

import { plainParagraphs } from "#web/domain/plain-text.ts";

it("keeps the words of a fragment and drops its markup and formulas", () => {
  const html = String.raw`<p>Пусть <span class="math inline">A &lt; B</span> &amp; <strong>ранг</strong>.</p>
<ul><li>первый;</li><li></li></ul>
<p><span
class="math display">\det A</span></p>`;
  const [first, ...rest] = plainParagraphs(html);
  expect(first?.replaceAll("\u{A0}", "")).toBe("Пусть  & ранг.");
  expect(rest[0]).toBe("первый;");
  expect(rest.join("")).not.toMatch(/det|</u);
  // The formula of the last paragraph keeps its place.
  expect(rest).toHaveLength(2);
  expect(rest[1]).toContain("\u{A0}");
});

it("keeps the words on both sides of a line break apart", () => {
  expect(plainParagraphs("<p>первая<br />\nвторая<br>третья</p>")).toEqual([
    "первая\nвторая\nтретья",
  ]);
});
