import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const TOPICS = 24;
const QUESTIONS = 4;
const LECTURE = "01_test";

const SECTIONS = [
  { id: "sec:exam1:all-definition", level: 1, text: "Определения" },
  { id: "sec:exam1:all-proof", level: 1, text: "Доказательства" },
] as const;

const section = ({ id, text }: { readonly id: string; readonly text: string }): string =>
  `<section id="${id}"><h1>${text}</h1></section>`;

const questions = (kind: string) =>
  Array.from({ length: TOPICS * QUESTIONS }, (_, index) => ({
    answer: "",
    id: `${kind}-${String(index)}`,
    kind,
    note: "",
    refs: [{ doc: LECTURE, id: "thm:lec01:main" }],
    solution: "<p>Строка ответа.</p>".repeat(6),
    text: `<p>Вопрос ${kind} ${String(index + 1)}</p>`,
    topic: `t${String(Math.floor(index / QUESTIONS))}`,
  }));

const part = (kind: string) => ({
  count: 1,
  joint: false,
  kind,
  points: "",
  proofs: false,
  title: kind,
});

/** An exam page with two long lists: the second one starts far below the first screen. */
const openExam = async (page: Page, hash: string): Promise<void> => {
  await mockSiteData(page);
  const json = (path: string, body: unknown) =>
    page.route(`**/data/${path}`, (route) => route.fulfill({ json: body }));
  await json("courses.json", {
    lectures: {
      algebra: [{ date: "2026-09-03", lecture: 1, title: "Тестовая лекция", week_id: LECTURE }],
    },
    preps: { algebra: [{ bank: true, id: "exam1", pdf: false, title: "Подготовка к экзамену" }] },
    programs: [],
  });
  await json("algebra/exam1/bank.json", {
    questions: [...questions("definition"), ...questions("proof")],
    ticket: [part("definition"), part("proof")],
    topic_sections: false,
    topics: Object.fromEntries(
      Array.from({ length: TOPICS }, (_, index) => [
        `t${String(index)}`,
        `Тема ${String(index + 1)}`,
      ]),
    ),
  });
  const document = async (id: string, meta: object, html: string) => {
    await json(`algebra/${id}/meta.json`, { date_ru: "", lecture: 0, title: id, toc: [], ...meta });
    await page.route(`**/data/algebra/${id}/fragment.html`, (route) =>
      route.fulfill({ body: html, contentType: "text/html" }),
    );
  };
  await document(
    "exam1",
    { kind: "prep", toc: SECTIONS },
    SECTIONS.map((item) => section(item)).join(""),
  );
  await document(
    LECTURE,
    { kind: "notes", lecture: 1 },
    '<div class="nb nb-theorem" id="thm:lec01:main"><div class="nb-body"><p>Теорема.</p></div></div>',
  );
  await json("index.json", {
    algebra: {
      "thm:lec01:main": {
        id: "thm:lec01:main",
        lecture: 1,
        name: "Теорема",
        number: "1.1",
        title: "",
        type: "theorem",
        week_id: LECTURE,
      },
    },
  });
  await page.goto(`/algebra/exam1${hash}`);
};

/** The lists are long, so they are drawn part by part: wait for the last question. */
const lastQuestion = (page: Page) => page.getByText(`Вопрос proof ${String(TOPICS * QUESTIONS)}`);

test("a link to the second list stays on it while the first one grows", async ({ page }) => {
  await openExam(page, "#sec:exam1:all-proof");
  await expect(lastQuestion(page)).toBeAttached({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Доказательства" })).toBeInViewport();
});

for (const hash of ["", "#sec:exam1:all-definition"]) {
  test(`«Назад» from a lecture returns to the same question (opened at «${hash}»)`, async ({
    page,
  }) => {
    await openExam(page, hash);
    await expect(lastQuestion(page)).toBeAttached({ timeout: 15_000 });
    const question = page.getByRole("listitem").filter({ hasText: "Вопрос proof 50" });
    // A wheel first: the reader takes over from the anchor.
    await page.mouse.wheel(0, 100);
    // By the topic first: inside a list whose layout is skipped offscreen, WebKit scrolls to a wrong place.
    const topic = page.getByRole("heading", { exact: true, name: "Тема 13" }).last();
    await topic.evaluate((heading) => {
      heading.scrollIntoView({ block: "start" });
    });
    await expect(question).toBeInViewport();
    const top = async () => (await question.boundingBox())?.y ?? NaN;
    // Measured at the click itself: offscreen blocks may still be settling before it.
    await question.evaluate((item) => {
      const remember = (): void => {
        document.documentElement.dataset["before"] = String(item.getBoundingClientRect().top);
      };
      item.addEventListener("click", remember, { capture: true });
    });
    await question.getByRole("link", { name: /Теорема 1\.1/u }).click();
    await expect(page).toHaveURL(/01_test/u);
    await expect(question).toHaveCount(0);
    const before = Number(await page.locator("html").getAttribute("data-before"));
    await page.goBack();
    await expect(question).toBeInViewport();
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThan(5);
  });
}
