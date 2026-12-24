/* eslint-disable unicorn/no-incorrect-template-string-interpolation -- the fixtures are LaTeX, whose braces look like placeholders */
import { expect, test } from "bun:test";

// eslint-disable-next-line import-x/no-relative-packages -- the fixture is shared with the site's tests
import markdownLinks from "../../../web/tests/support/chat-markdown-links.json";
import { isValidAssistantQuote, isValidCourseQuote } from "../../src/chat/quote-validation";
import { TrackedD1 } from "../../src/db";
import { SqliteD1Shim } from "../support/d1";

const answered = (contentTex: string) => {
  const shim = new SqliteD1Shim();
  shim.sqlite
    .query(
      "INSERT INTO chat_threads (id, title, browser_id, created_at, updated_at) VALUES ('t', 'Test', 'owner', 1, 1)",
    )
    .run();
  shim.sqlite
    .query(
      "INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at) VALUES ('a', 't', 1, 'assistant', 'done', ?, '', '', 1, 1)",
    )
    .run(contentTex);
  return { db: new TrackedD1(shim.asD1()), shim };
};

test("accepts the visible adjacent cells of an owned, completed assistant answer", async () => {
  const table = "| Операция | Результат |\n| --- | --- |\n| **Сумма** | $|x|$ |";
  const { db, shim } = answered(table);
  const quote = { messageId: "a", label: "Ответ", tex: "Сумма$|x|$" };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(true);
  expect(await isValidAssistantQuote(db, "t", quote, "another-browser")).toBe(false);
  expect(await isValidAssistantQuote(db, "t", { ...quote, tex: "СуммаВымысел" }, "owner")).toBe(
    false,
  );
  shim.sqlite
    .query("UPDATE chat_messages SET content_tex = ? WHERE id = 'a'")
    .run(`\`\`\`md\n${table}\n\`\`\``);
  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(false);
});

test.each(["", "**"])("accepts a quote around an external link (emphasis: %s)", async (mark) => {
  const { db } = answered(
    `Вот ${mark}[график $ x $](https://example.test/graph_(parabola))${mark}. Дальше пояснение.`,
  );
  const quote = { messageId: "a", label: "Ответ", tex: "Вот график $x$. Дальше" };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(true);
});

test("does not strip the destination of an invalid external link", async () => {
  const { db } = answered("Вот [график](https://?). Дальше пояснение.");
  const quote = { messageId: "a", label: "Ответ", tex: "Вот график. Дальше" };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(false);
});

const tableShape = "Сумма | Разность\n--- | ---";

test.each([
  ["heading", `# ${tableShape}`],
  ["heading at the start of indented prose", `    # ${tableShape}`],
  ["display math", `$$\n${tableShape}\n$$`],
  ["TeX display math", `\\[\nx\n${tableShape}\ny\n\\]`],
])("does not accept fabricated adjacent table cells in %s", async (_kind, contentTex) => {
  const { db } = answered(contentTex);
  const quote = { messageId: "a", label: "Ответ", tex: "СуммаРазность" };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(false);
});

test("accepts adjacent cells in a table after display math or a heading", async () => {
  const { db } = answered(`$$|x|$$\n# Пример | Сумма\n\n${tableShape}\nСумма | \\( x+1 \\)`);
  const quote = { messageId: "a", label: "Ответ", tex: "Сумма$x+1$" };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(true);
});

test.each(markdownLinks)(
  "$name has the same selection text on the server",
  async ({ answer, quote, href }) => {
    const { db } = answered(answer);
    expect(
      await isValidAssistantQuote(db, "t", { messageId: "a", label: "Ответ", tex: quote }, "owner"),
    ).toBe(href !== null);
  },
);

test("accepts a selection across paragraphs of an assistant Markdown blockquote", async () => {
  const { db } = answered("Ответ:\n> **Да**, $a>b$.\n>\n> См. [лекцию](#лекция).\nИтог.");
  const quote = { messageId: "a", label: "Ответ", tex: "Да, $a>b$. См. лекцию." };

  expect(await isValidAssistantQuote(db, "t", quote, "owner")).toBe(true);
});

test("validates a browser quote across a rendered reference and the next section", async () => {
  const shim = new SqliteD1Shim();
  const source = `# Контекст

В лекции 11 сформулирована основная теорема алгебры: у многочлена положительной степени с комплексными коэффициентами есть хотя бы один комплексный корень (теорема [-@thm:lec11:fta]). Сначала выведем из неё с помощью теоремы Безу, что корней ровно $n$ с учетом кратности, и разложим многочлен на неприводимые множители — над $\\mathbb{C}$ и над $\\R$. Затем — формулы Виета, связь корней с коэффициентами. Во второй части начинается аналитическая геометрия: векторы, скалярное произведение, базис пространства (любые три некомпланарных вектора) и матрица Грама, через которую скалярное произведение считается по координатам в любом базисе.

# После прочтения ты сможешь

- находить остаток от деления многочлена на $z - c$ по теореме Безу и схеме Горнера, определять кратность корня;
- раскладывать многочлен над $\\mathbb{C}$ на линейные множители, зная его корни;

Дальше время заняла другая лекция.`;
  const db = new TrackedD1(shim.asD1());
  await db.run(
    db
      .prepare(`INSERT INTO course_documents
        (id, course, doc_kind, doc_id, title, outline_json, body_tex, content_hash, updated_at)
        VALUES ('algebra', 'algebra', 'lecture', 'polynomials', 'Многочлены', '[]', ?, 'h', 1)`)
      .bind(source),
  );
  const tex = source
    .slice(0, source.lastIndexOf(" над $"))
    .replace("[-@thm:lec11:fta]", "11.48 (лекция 11)")
    .replaceAll(/^[#-]+ /gm, "")
    .replaceAll(/\s+/g, " ");
  const quote = { label: "Контекст", tex };
  expect(await isValidCourseQuote(db, "algebra", "polynomials", quote)).toBe(true);
  expect(await isValidCourseQuote(db, "algebra", "other", quote)).toBe(false);
});
/* eslint-enable unicorn/no-incorrect-template-string-interpolation -- end of the LaTeX fixtures */
