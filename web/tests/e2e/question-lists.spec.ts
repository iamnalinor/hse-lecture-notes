import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const TOPICS = 24;
const QUESTIONS = 4;
const LECTURE = "01_test";

const LISTS = [
  { id: "sec:exam1:all-definition", level: 2, text: "Определения" },
  { id: "sec:exam1:all-proof", level: 2, text: "Доказательства" },
] as const;
const SECTIONS = [
  { id: "sec:exam1:generator", level: 1, text: "Генератор вариантов" },
  { id: "sec:exam1:theory", level: 1, text: "Теория" },
  ...LISTS,
  { id: "sec:exam1:about", level: 1, text: "Об экзамене" },
] as const;

const FRAGMENT = `<section id="sec:exam1:generator"><h1>Генератор вариантов</h1></section>
<section id="sec:exam1:theory"><h1>Теория</h1>${LISTS.map(
  ({ id, text }) => `<section id="${id}"><h2>${text}</h2></section>`,
).join("")}</section>
<section id="sec:exam1:about"><h1>Об экзамене</h1><p>25 декабря.</p></section>`;

const WIDE_FORMULA = `<p><span class="math inline">${"x + ".repeat(80)}1</span></p>`;

const questions = (kind: string) =>
  Array.from({ length: TOPICS * QUESTIONS }, (_, index) => ({
    answer: "",
    id: `${kind}-${String(index)}`,
    kind,
    refs: [],
    solution: `${"<p>Строка ответа.</p>".repeat(6)}<p><a href="#" data-ref="thm:lec01:main">Теорема 1.1</a></p>`,
    text: `<p>Вопрос ${kind} ${String(index + 1)}</p>${index === 49 ? WIDE_FORMULA : ""}`,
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
  await document("exam1", { kind: "prep", toc: SECTIONS }, FRAGMENT);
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

/** The official list of a kind. The generator draws its questions at random, so any of them may be on the page twice. */
const officialList = (page: Page, kind: "definition" | "proof") =>
  page.locator(`[id="sec:exam1:all-${kind}"]`);

/** A question far below the first screen; it has a wide formula. */
const middleRow = (page: Page, kind: "definition" | "proof") =>
  officialList(page, kind)
    .getByRole("listitem")
    .filter({ hasText: `Вопрос ${kind} 50` });

/** The last question is on the page at once, as plain text until it is near the screen. */
const lastQuestion = (page: Page) =>
  officialList(page, "proof").getByText(`Вопрос proof ${String(TOPICS * QUESTIONS)}`);

test("a link to the second list stays on it while the first one grows", async ({ page }) => {
  await openExam(page, "#sec:exam1:all-proof");
  await expect(lastQuestion(page)).toBeAttached({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Доказательства" })).toBeInViewport();
});

for (const hash of ["#sec:exam1:theory", "#sec:exam1:all-definition"]) {
  test(`«Назад» from a lecture returns to the same question (opened at «${hash}»)`, async ({
    page,
  }) => {
    await openExam(page, hash);
    await expect(lastQuestion(page)).toBeAttached({ timeout: 15_000 });
    const question = middleRow(page, "proof");
    // A wheel first: the reader takes over from the anchor.
    await page.mouse.wheel(0, 100);
    await question.evaluate((row) => {
      row.scrollIntoView({ block: "start" });
    });
    await expect(question).toBeInViewport();
    // Typesetting replaces the row: the listener below needs the final one.
    const link = question.getByRole("link", { name: /Теорема 1\.1/u });
    await expect(link).toBeVisible();
    const top = async () => (await question.boundingBox())?.y ?? NaN;
    // Measured at the click itself: offscreen blocks may still be settling before it.
    await question.evaluate((item) => {
      const remember = (): void => {
        document.documentElement.dataset["before"] = String(item.getBoundingClientRect().top);
      };
      item.addEventListener("click", remember, { capture: true });
    });
    await link.click();
    await expect(page).toHaveURL(/01_test/u);
    await expect(question).toHaveCount(0);
    const before = Number(await page.locator("html").getAttribute("data-before"));
    await page.goBack();
    await expect(question).toBeInViewport();
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThan(5);
  });
}

test("the tabs keep a generated variant and stay in the address", async ({ page }) => {
  await openExam(page, "");
  await expect(page.getByRole("heading", { name: "Об экзамене" })).toBeVisible();
  // The variant is there at once; the heading of its part stands for it.
  const variant = page.getByRole("heading", { name: "definition", exact: true });
  await expect(variant).toBeVisible();
  // What is on screen from the start does not fade in; the opened tab does.
  const fading = page.locator('[data-fade-in="tab"]:visible');
  await expect(fading).toHaveCount(0);

  await page.locator("label").filter({ hasText: "Теория" }).click();
  await expect(page).toHaveURL(/#sec:exam1:theory$/u);
  await expect(
    officialList(page, "definition").getByText("Вопрос definition 1", { exact: true }),
  ).toBeVisible();
  await expect(fading.first()).toHaveCSS("animation-name", "page-in");
  await expect(variant).toBeHidden();
  await expect(page.getByRole("heading", { name: "Об экзамене" })).toBeHidden();
  await page.locator("label").filter({ hasText: "Генератор вариантов" }).click();
  await expect(variant).toBeVisible();

  await page.getByRole("radio", { name: "Генератор вариантов" }).press("ArrowRight");
  await expect(variant).toBeHidden();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Теория" })).toBeChecked();
});

test("a wide formula far below the screen gets a tab stop once it is near", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 390 });
  await openExam(page, "#sec:exam1:theory");
  await expect(lastQuestion(page)).toBeAttached({ timeout: 15_000 });
  await page.mouse.wheel(0, 100);
  const row = middleRow(page, "proof");
  await row.evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });
  await expect(row.locator(".math-inline")).toHaveAttribute("tabindex", "0");
});

test("formulas far below the screen wait, and a new variant does not move the page", async ({
  page,
}) => {
  await openExam(page, "");
  const generate = page.getByRole("button", { name: "Сгенерировать" });
  // The page scrolls once its variant is here.
  await expect(page.getByRole("listitem").first()).toBeVisible();
  const desktop = page.viewportSize();
  await page.setViewportSize({ height: 400, width: 1280 });
  await page.evaluate(() => {
    globalThis.scrollTo(0, 60);
  });
  // Not `click`: it would itself scroll to a button under the sticky header.
  await generate.dispatchEvent("click");
  // A scroll to the variant, were there one, would start by the next frames.
  const tops = await page.evaluate(async () => {
    const seen: number[] = [];
    for (let frame = 0; frame < 20; frame += 1) {
      await new Promise((resolve) => {
        globalThis.requestAnimationFrame(resolve);
      });
      seen.push(globalThis.scrollY);
    }
    return seen;
  });
  expect(new Set(tops)).toStrictEqual(new Set([60]));
  await page.setViewportSize(desktop ?? { height: 720, width: 1280 });

  await page.locator("label").filter({ hasText: "Теория" }).click();
  await expect(lastQuestion(page)).toBeAttached();
  const wide = middleRow(page, "definition");
  await expect(wide.locator(".katex")).toHaveCount(0);
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  const tabs = await page.getByRole("radiogroup").boundingBox();
  expect(Math.abs((title?.y ?? 0) - (tabs?.y ?? 0))).toBeLessThan(10);
  await wide.evaluate((element) => {
    element.scrollIntoView();
  });
  await expect(wide.locator(".katex").first()).toBeVisible();
});
