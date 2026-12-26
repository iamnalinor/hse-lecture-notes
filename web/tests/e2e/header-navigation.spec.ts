import { expect, type Page, test } from "@playwright/test";

import { hasMobileEmulation, phone } from "./support/phone.ts";
import { mockSiteData } from "./support/site-data.ts";

const FIRST = "/algebra/01_test/";
const SECOND = "/algebra/02_test/";

const openLecture = async (page: Page): Promise<void> => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          algebra: [1, 2].map((lecture) => ({
            date: "2026-09-03",
            lecture,
            title: `Тестовая лекция ${String(lecture)}`,
            week_id: `0${String(lecture)}_test`,
          })),
        },
      },
    }),
  );
  await page.route("**/data/algebra/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        kind: "notes",
        lecture: route.request().url().includes(FIRST) ? 1 : 2,
        title: "Тестовая лекция",
        toc: [
          { id: "section", level: 1, text: "Раздел" },
          { id: "vectors", level: 2, text: "Векторы в пространстве" },
        ],
      },
    }),
  );
  await page.route("**/data/index.json", (route) =>
    route.fulfill({
      json: {
        algebra: Object.fromEntries(
          [
            { id: "ex:second", name: "Пример", number: "2.1", type: "example" },
            { id: "eq:inner", name: "Формула", number: "2.2", type: "equation" },
          ].map((label) => [label.id, { ...label, lecture: 2, title: "", week_id: "02_test" }]),
        ),
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      body: String.raw`<section id="section"><h2>Раздел</h2><details><summary>Доказательство</summary><p>Текст доказательства.</p></details>
        <p><a class="ref" data-ref="ex:second" href="${SECOND}#ex:second">Пример из второй лекции</a></p>
        <div style="height: 1500px"></div><p id="later-example">Далёкий пример</p><div style="height: 800px"></div>
        <div id="ex:second"><p><span>Текст для выделения</span> <a class="ref" data-ref="eq:inner" href="#eq:inner">Номер формулы</a></p></div>
        <p id="eq:inner">Сама формула <span class="math inline">\frac{${"x^2 + ".repeat(24)}1}{1}</span></p>
        <p id="short-formula">Первый член <span class="math inline">a_1</span></p>
        <div id="prob:wide-solution" class="nb nb-problem" data-type="problem" data-number="1.1">
          <div class="nb-head"><span class="nb-name">Задача 1.1</span></div>
          <div class="nb-body"><p>Условие задачи.</p></div>
        </div>
        <div class="nb-solution"><p><span class="math display">${"x^2 + ".repeat(24)}1</span></p></div>
        ${"<p>Короткий абзац.</p>".repeat(80)}
        <section id="vectors"><h2>Векторы в пространстве</h2>
          ${"<p>Текст подраздела.</p>".repeat(40)}
        </section>
      </section>`,
      contentType: "text/html",
    }),
  );
  await page.goto(FIRST);
  await expect(page.getByRole("heading", { name: "Тестовая лекция" })).toBeVisible();
};

const countViewTransitions = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const { dataset } = document.documentElement;
      dataset["testTransitions"] = String(Number(dataset["testTransitions"] ?? 0) + 1);
      return start(update);
    };
  });
};

test.use({ colorScheme: "light", reducedMotion: "no-preference" });

test.describe("phone header", () => {
  test.use(phone({ width: 390, height: 740 }));

  test("changing theme keeps the scrolled lecture header pinned and its links interactive", async ({
    page,
  }) => {
    await countViewTransitions(page);
    await openLecture(page);
    await page.evaluate(() => {
      globalThis.scrollTo(0, 500);
    });
    await expect
      .poll(async () => await page.evaluate(() => globalThis.scrollY))
      .toBeGreaterThan(100);
    await page.getByRole("button", { name: "Темная тема" }).tap();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).not.toHaveAttribute("data-test-transitions");
    await expect
      .poll(async () => (await page.locator("[data-site-header]").boundingBox())?.y)
      .toBe(0);
  });
});

test("a burst of theme activations counts every click and starts only one desktop transition", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => {
    errors.push(error);
  });
  await countViewTransitions(page);
  await mockSiteData(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Темная тема" }).evaluate((button) => {
    // an even number: the theme ends up the same, and one counted click alone would change it
    for (let i = 0; i < 12; i++) {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
  });
  await expect(page.locator("html")).toHaveAttribute("data-test-transitions", "1");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-reveal");
  await page.getByRole("button", { name: "Темная тема" }).click();
  await expect(page.getByRole("button", { name: "Светлая тема" })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("a click through the snapshot of a running theme transition counts", async ({ page }) => {
  await countViewTransitions(page);
  await mockSiteData(page);
  await page.goto("/");
  const box = await page.getByRole("button", { name: "Темная тема" }).boundingBox();
  if (box === null) {
    throw new Error("The theme button is not visible");
  }
  // `locator.click` would wait for the snapshot to go: only the coordinates reach the page under it.
  const click = async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-test-transitions", "1");
  await click();
  await expect(page.getByRole("button", { name: "Темная тема" })).toBeEnabled();
});

test("neighbor arrows and cards open lectures without a return bar", async ({ page }) => {
  await openLecture(page);
  const returnBar = page.getByRole("complementary", { name: "Возврат" });
  await page.getByRole("link", { name: /^Следующая: лекция 2/u }).click();
  await expect(page).toHaveURL(SECOND);
  await expect(returnBar).toHaveCount(0);
  await page.getByRole("navigation", { name: "Соседние лекции" }).getByRole("link").click();
  await expect(page).toHaveURL(FIRST);
  await expect(page.locator("[data-page]")).toHaveCSS("opacity", "1");
  await expect(returnBar).toHaveCount(0);
});

test("the first TOC jump keeps a distant subsection heading below the sticky header", async ({
  page,
}) => {
  await openLecture(page);
  await page.locator(".ai-toc").getByRole("link", { name: "Векторы в пространстве" }).click();
  await expect(page).toHaveURL(/#vectors$/u);
  const heading = page.locator("#vectors h3");
  await expect(heading).toHaveClass(/\bflash\b/u);
  await expect(heading).not.toHaveClass(/\bflash\b/u);
  const gap = await heading.evaluate((element) => {
    const header = document.querySelector("[data-site-header]");
    return element.getBoundingClientRect().top - (header?.getBoundingClientRect().bottom ?? NaN);
  });
  expect(Math.abs(gap - 16)).toBeLessThanOrEqual(1);
});

test("typing in the sticky search field keeps the lecture scroll position", async ({ page }) => {
  await openLecture(page);
  await page.evaluate(() => {
    globalThis.scrollTo({ top: 650, behavior: "instant" });
  });
  const before = await page.evaluate(() => globalThis.scrollY);
  expect(before).toBeGreaterThan(500);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("матрица");
  await expect(page.getByRole("combobox", { name: "Поиск по конспектам" })).toHaveValue("матрица");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => globalThis.scrollY)).toBe(before);
});

test("a direct lecture link does not reuse the previous document's saved scroll", async ({
  page,
}) => {
  await openLecture(page);
  await page.evaluate(() => {
    globalThis.scrollTo({ top: 350, behavior: "instant" });
  });
  await page.goto(`${SECOND}#later-example`);
  const target = page.locator("#later-example");
  await expect(target).toHaveClass(/\bflash\b/u);
  await expect(target).not.toHaveClass(/\bflash\b/u);
  await expect(target).toBeInViewport();
  expect((await target.boundingBox())?.y).toBeGreaterThanOrEqual(60);
  await page.evaluate(() => {
    globalThis.scrollTo({ top: 350, behavior: "instant" });
  });
  await page.reload();
  await expect(target).toHaveClass(/\bflash\b/u);
  await expect(target).not.toHaveClass(/\bflash\b/u);
  await expect(target).toBeInViewport();
});

test("reduced motion makes reading disclosures open and close without animation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLecture(page);
  const details = page.locator("details").filter({ hasText: "Текст доказательства." });
  await expect(details).toHaveCount(1);
  for (const isOpen of [false, true]) {
    await details.evaluate((el, value) => el.toggleAttribute("open", value), isOpen);
    expect(
      await details.evaluate((el) => getComputedStyle(el, "::details-content").transitionDuration),
    ).toBe("0s");
  }
});

test("selecting text in a source card stays on the page and a nested link opens its own target", async ({
  page,
}) => {
  await openLecture(page);
  await page.getByRole("link", { name: "Пример из второй лекции" }).hover();
  const card = page.getByRole("tooltip");
  const text = card.getByText("Текст для выделения");
  await expect(text).toBeVisible();
  await text.evaluate((el) => {
    const selection = globalThis.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection?.removeAllRanges();
    selection?.addRange(range);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(page).toHaveURL(FIRST);
  await card.getByRole("link", { name: "Номер формулы" }).click();
  await expect(page).toHaveURL(`${SECOND}#eq:inner`);
});

test("touch exit does not close an open source card", async ({ browser, browserName }) => {
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: hasMobileEmulation(browserName),
  });
  try {
    await openLecture(page);
    await page.getByRole("link", { name: "Пример из второй лекции" }).tap();
    const card = page.getByRole("tooltip");
    await expect(card).toBeVisible();
    await card.dispatchEvent("pointerout", { pointerType: "touch", relatedTarget: null });
    await page.evaluate(
      async () => await new Promise((resolve) => globalThis.setTimeout(resolve, 220)),
    );
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).not.toBeVisible();
  } finally {
    await page.close();
  }
});

test("only an overlong inline formula scrolls on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await openLecture(page);
  const formula = page.locator("#eq\\:inner .math-inline");
  // In WebKit, Playwright does not scroll to an element inside a block whose layout is skipped, so scroll to the block.
  await page.locator("#eq\\:inner").scrollIntoViewIfNeeded();
  await expect(formula).toBeInViewport();
  // Offscreen formulas are measured once they are near the screen, a frame after the scroll.
  await expect(formula).toHaveAttribute("tabindex", "0");
  const scroll = await formula.evaluate((el) => {
    el.scrollTo({ left: el.scrollWidth, behavior: "instant" });
    return { formula: el.scrollLeft, page: document.documentElement.scrollLeft };
  });
  expect(scroll.formula).toBeGreaterThan(100);
  expect(scroll.page).toBe(0);
  const short = page.locator("#short-formula .math-inline");
  await expect(short).toHaveCSS("overflow-x", "visible");
  await expect(short).not.toHaveAttribute("tabindex");
  // On the baseline of its line: centred on it, a single letter sinks below the text.
  await expect(short).toHaveCSS("vertical-align", "baseline");
});

test("a wide formula in an opened solution can scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLecture(page);
  await page.getByRole("button", { name: "Решение" }).click();
  const formula = page.locator("#prob\\:wide-solution .math-display");
  await expect(formula).toBeVisible();
  const scroll = await formula.evaluate((el) => {
    el.scrollTo({ left: el.scrollWidth, behavior: "instant" });
    return { formula: el.scrollLeft, page: document.documentElement.scrollLeft };
  });
  expect(scroll.formula).toBeGreaterThan(100);
  expect(scroll.page).toBe(0);
});
