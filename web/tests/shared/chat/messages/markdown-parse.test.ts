import { expect, it } from "vitest";

import {
  parseChatBlocks,
  safeStreamCut,
  scanInlinePieces,
} from "#web/shared/chat/messages/markdown-parse.ts";

it("separates a list from its introduction and following paragraph without blank lines", () => {
  expect(
    parseChatBlocks(
      "Задачу нужно защитить устно:\n- **OK** — приняли.\n- **RJ** — не приняли.\nМожно исправить и отправить снова.",
    ),
  ).toEqual([
    { kind: "paragraph", value: "Задачу нужно защитить устно:" },
    { kind: "list", ordered: false, items: ["**OK** — приняли.", "**RJ** — не приняли."] },
    { kind: "paragraph", value: "Можно исправить и отправить снова." },
  ]);
});

it("keeps multiline items and blank-separated list items together", () => {
  expect(
    parseChatBlocks(
      "Порядок:\n1. Найди условие.\n   Проверь ограничения.\n\n2. Реши задачу.\n\n### Проверка\n- Подставь ответ.\n- Проверь границы.",
    ),
  ).toEqual([
    { kind: "paragraph", value: "Порядок:" },
    { kind: "list", ordered: true, items: ["Найди условие. Проверь ограничения.", "Реши задачу."] },
    { kind: "heading", tag: "h3", value: "Проверка" },
    { kind: "list", ordered: false, items: ["Подставь ответ.", "Проверь границы."] },
  ]);
});

it("accepts standard TeX delimiters without treating display math as a material link", () => {
  expect(
    parseChatBlocks(
      String.raw`Для \(f(x)>0\): \[f(x)^{g(x)}=e^{g(x)\ln f(x)}.\] См. [памятку](/calculus/quiz_limits).`,
    ),
  ).toEqual([
    { kind: "paragraph", value: "Для $f(x)>0$:" },
    { kind: "display-math", value: String.raw`f(x)^{g(x)}=e^{g(x)\ln f(x)}.` },
    { kind: "paragraph", value: "См. [памятку](/calculus/quiz_limits)." },
  ]);
});

it("preserves TeX delimiter examples inside inline and fenced code", () => {
  const source = [
    "Пиши \\(x\\), пример кода: `\\[y\\]`.",
    "",
    "```tex",
    String.raw`\(z\)`,
    "```",
  ].join("\n");
  expect(parseChatBlocks(source)).toEqual([
    { kind: "paragraph", value: "Пиши $x$, пример кода: `\\[y\\]`." },
    { kind: "code", lang: "tex", value: String.raw`\(z\)` },
  ]);
});

it.each([String.raw`Вычислим \(x^2`, String.raw`Вычислим \[x^2`])(
  "hides incomplete standard TeX while streaming: %s",
  (source) => {
    expect(safeStreamCut(source)).toBe("Вычислим ");
  },
);

it("preserves matrix row spacing inside existing and standard display math", () => {
  const formula = String.raw`\begin{pmatrix}1 & 2 \\[2pt] 3 & 4\end{pmatrix}`;
  for (const source of [`$$${formula}$$`, String.raw`\[${formula}\]`]) {
    expect(parseChatBlocks(source)).toEqual([{ kind: "display-math", value: formula }]);
  }
});

it("separates headings from adjacent prose and preserves display math and fenced code", () => {
  const source = [
    "Решение СЛАУ",
    "### Матричная запись",
    "Матрица $A$",
    "$$A x = b$$",
    "### Метод Гаусса",
    "```c",
    "#include <stdio.h>",
    "```",
  ].join("\n");
  expect(parseChatBlocks(source)).toEqual([
    { kind: "paragraph", value: "Решение СЛАУ" },
    { kind: "heading", tag: "h3", value: "Матричная запись" },
    { kind: "paragraph", value: "Матрица $A$" },
    { kind: "display-math", value: "A x = b" },
    { kind: "heading", tag: "h3", value: "Метод Гаусса" },
    { kind: "code", lang: "c", value: "#include <stdio.h>" },
  ]);
});

it("renders emphasis without consuming multiplication inside math or code", () => {
  const pieces = scanInlinePieces("_другая операция_ foo_bar_baz $a_i*b_j$ `a*b*c` *тоже курсив*");
  expect(pieces.map((piece) => (piece.kind === "plain" ? piece.text : piece.span.kind))).toEqual([
    "italic",
    " foo_bar_baz $a_i*b_j$ ",
    "code",
    " ",
    "italic",
  ]);
});

it.each([" ", "\n", "\n  "])(
  "accepts whitespace around material link destinations: %j",
  (space) => {
    const target = "/calculus/09_nov06_asymptotes_o_symbols#def:lec09:o";
    const source = `Это определение есть в [лекции об О-символике](${space}${target}${space}).`;
    const blocks = parseChatBlocks(source);
    const paragraph = blocks[0];
    expect(paragraph?.kind).toBe("paragraph");
    if (paragraph?.kind !== "paragraph") {
      throw new Error("Missing paragraph");
    }
    const spans = scanInlinePieces(paragraph.value)
      .filter((piece) => piece.kind === "span")
      .map((piece) => piece.span);
    expect(spans).toMatchObject([{ kind: "ref", label: "лекции об О-символике", target }]);
  },
);

it("keeps the material-link restriction when trimming whitespace", () => {
  expect(
    scanInlinePieces("[ссылка]( javascript:alert(1) )").some((piece) => piece.kind === "span"),
  ).toBe(false);
});

it("recognizes canonical legal citations and rejects deeper paths", () => {
  const target = "/legal/pud/#p_1";
  expect(scanInlinePieces(`[п. 1](${target})`)).toMatchObject([
    { kind: "span", span: { kind: "ref", label: "п. 1", target } },
  ]);
  expect(
    scanInlinePieces("[п. 1](/legal/pud/extra/#p_1)").some((piece) => piece.kind === "span"),
  ).toBe(false);
});

it("keeps ordinary interval brackets in prose before a citation", () => {
  expect(scanInlinePieces("На [a,b] см. [лекцию](#sec)")).toMatchObject([
    { kind: "plain", text: "На [a,b] см. " },
    { kind: "span", span: { kind: "ref", label: "лекцию", target: "sec" } },
  ]);
});

it("parses a GFM table with alignment, math holding |, code and an escaped pipe in cells", () => {
  expect(
    parseChatBlocks(
      [
        "Сравним:",
        "",
        "| Норма | Формула | Код |",
        "|:--|:-:|--:|",
        "| модуль | $|x|$ | `a || b` |",
        String.raw`| знак \| | $x$ | — |`,
        "",
        "Итог.",
      ].join("\n"),
    ),
  ).toEqual([
    { kind: "paragraph", value: "Сравним:" },
    {
      kind: "table",
      align: ["left", "center", "right"],
      header: ["Норма", "Формула", "Код"],
      rows: [
        ["модуль", "$|x|$", "`a || b`"],
        ["знак |", "$x$", "—"],
      ],
    },
    { kind: "paragraph", value: "Итог." },
  ]);
});

it("keeps lines with pipes as text when no separator row follows", () => {
  expect(parseChatBlocks("| a | b |\nпросто текст")).toEqual([
    { kind: "paragraph", value: "| a | b | просто текст" },
  ]);
});

it("pads short rows and drops extra cells, so every row has the header's width", () => {
  expect(parseChatBlocks("a | b\n--- | ---\n1 |\n1 | 2 | 3")).toEqual([
    {
      kind: "table",
      align: [null, null],
      header: ["a", "b"],
      rows: [
        ["1", ""],
        ["1", "2"],
      ],
    },
  ]);
});

it("treats a pipe right after an even run of backslashes as a cell boundary", () => {
  expect(
    parseChatBlocks(["| a | b | c |", "|---|---|---|", String.raw`| x\\| y | z\\|`].join("\n")),
  ).toEqual([
    {
      kind: "table",
      align: [null, null, null],
      header: ["a", "b", "c"],
      rows: [[String.raw`x\\`, "y", String.raw`z\\`]],
    },
  ]);
});

it("keeps a heading with a pipe as a heading even when a separator row follows", () => {
  expect(parseChatBlocks("### A | B\n|---|---|")).toEqual([
    { kind: "heading", tag: "h3", value: "A | B" },
    { kind: "paragraph", value: "|---|---|" },
  ]);
});

it("keeps a NUL inside a cell as text, not as a boundary", () => {
  expect(parseChatBlocks("| a | b |\n|---|---|\n| x\0y | z |")).toEqual([
    { kind: "table", align: [null, null], header: ["a", "b"], rows: [["x\0y", "z"]] },
  ]);
});

it("groups marked lines into a quote and ends it at unmarked prose", () => {
  expect(
    parseChatBlocks("Вступление.\n> **Да**, $a > b$.\n> Продолжение.\n>\n> Абзац.\nИтог."),
  ).toEqual([
    { kind: "paragraph", value: "Вступление." },
    {
      kind: "blockquote",
      children: [
        { kind: "paragraph", value: "**Да**, $a > b$. Продолжение." },
        { kind: "paragraph", value: "Абзац." },
      ],
    },
    { kind: "paragraph", value: "Итог." },
  ]);
});

it("keeps quoted display math and fenced code in the quote", () => {
  expect(parseChatBlocks("> $$\n> a > b\n> $$\n>\n> ```sh\n> >output\n> ```")).toEqual([
    {
      kind: "blockquote",
      children: [
        { kind: "display-math", value: "a > b" },
        { kind: "code", lang: "sh", value: ">output" },
      ],
    },
  ]);
});

it("leaves greater-than signs in comparisons, math and code", () => {
  expect(parseChatBlocks("a > b\n>= 2\n`> inline`\n$$a\n> b$$\n```sh\n>output\n```")).toEqual([
    { kind: "paragraph", value: "a > b >= 2 `> inline`" },
    { kind: "display-math", value: "a\n> b" },
    { kind: "code", lang: "sh", value: ">output" },
  ]);
});

it("removes only the line ending before a closing code fence", () => {
  expect(parseChatBlocks("```js\r\na\r\nb\r\n```")).toEqual([
    { kind: "code", lang: "js", value: "a\r\nb" },
  ]);
});
