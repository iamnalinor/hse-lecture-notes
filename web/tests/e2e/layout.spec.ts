import { expect, type Page, test } from "@playwright/test";

import { SLOGANS } from "#web/domain/slogans.ts";

import { mockChat } from "./support/chat.ts";
import { phone } from "./support/phone.ts";
import { addScrollPanel } from "./support/scroll-panel.ts";
import { mockSiteData } from "./support/site-data.ts";

const WIDTHS = [320, 360, 390, 640, 768, 1024, 1280] as const;

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (found === null) {
    throw new Error(`${selector} is not visible`);
  }
  return found;
};

for (const width of WIDTHS) {
  test.describe(`${String(width)} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ height: 900, width });
      await mockSiteData(page);
      await page.goto("/");
      await expect(page.locator("[data-page]")).toBeVisible();
    });

    test("the responsive logo stays centered beside 40px header controls", async ({ page }) => {
      const logo = await box(page, "[data-site-header] [data-logo-mark]");
      const theme = await page.locator("[data-site-header] button").last().boundingBox();
      if (theme === null) {
        throw new Error("theme toggle is not visible");
      }
      expect(Math.round(logo.height)).toBe(width < 640 ? 40 : 28);
      expect(Math.round(theme.height)).toBe(40);
      expect(Math.round(logo.width)).toBe(Math.round(logo.height));
      expect(Math.abs(logo.y + logo.height / 2 - (theme.y + theme.height / 2))).toBeLessThan(1);
    });

    test("Courses removes its top padding on desktop and keeps the rule invisible", async ({
      page,
    }) => {
      const courses = page.locator("#courses");
      const intro = page.locator("section:has(> [data-home-introduction-copy])");
      const sectionPadding = width < 640 ? "40px" : "64px";
      await expect(courses).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
      await expect(courses).toHaveCSS(
        "padding-top",
        width < 640 || width >= 1024 ? "0px" : sectionPadding,
      );
      await expect(intro).toHaveCSS("padding-bottom", width >= 1024 ? "0px" : sectionPadding);
    });
  });
}

test("the home page omits the counters and links to the sections under the courses", async ({
  page,
}) => {
  await mockSiteData(page);
  await page.goto("/");
  await expect(page.locator("#courses")).toBeVisible();
  await expect(page.locator("main section").first().locator("dl")).toHaveCount(0);
  for (const path of ["/legal/", "/ejudge/", "/programs/"]) {
    await expect(page.locator(`#courses a[href="${path}"]`)).toBeVisible();
  }
});

test("the header search at 390 px shows the start of a long query", async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 390 });
  await mockSiteData(page);
  await page.goto("/");
  const field = page.getByRole("combobox", { name: "Поиск по конспектам" });
  await field.fill("определитель");
  const state = await field.evaluate((input) => ({
    clientWidth: input.clientWidth,
    scrollLeft: input.scrollLeft,
    scrollWidth: input.scrollWidth,
  }));
  expect(state.scrollLeft).toBe(0);
  expect(state.scrollWidth).toBeLessThanOrEqual(state.clientWidth);
});

for (const width of [320, 327, 390, 768, 1024, 1280]) {
  test(`${String(width)} px: the home slogan reserves its height, nothing moves when the other layers mount`, async ({
    page,
  }) => {
    type SloganSnapshot = {
      readonly layers: number;
      readonly heading: number;
      readonly below: number;
    };
    await page.setViewportSize({ height: 900, width });
    await mockSiteData(page);
    // Every change of the h1 is measured right where it happens (forced layout in the observer).
    await page.addInitScript(() => {
      const snapshots: SloganSnapshot[] = [];
      Object.assign(globalThis, { sloganSnapshots: snapshots });
      new MutationObserver(() => {
        const heading = document.querySelector("h1");
        const below = heading?.parentElement?.nextElementSibling;
        if (heading === null || below === null || below === undefined) {
          return;
        }
        const layers = heading.querySelectorAll(".slogan-layer").length;
        if (snapshots.at(-1)?.layers !== layers) {
          snapshots.push({
            below: below.getBoundingClientRect().top,
            heading: heading.getBoundingClientRect().height,
            layers,
          });
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/");
    await expect(page.locator("h1 .slogan-layer")).toHaveCount(SLOGANS.length);
    const snapshots = await page.evaluate(
      () => (globalThis as unknown as { sloganSnapshots: SloganSnapshot[] }).sloganSnapshots,
    );
    // the first render has the default slogan alone, then all of them
    expect(snapshots.map((snapshot) => snapshot.layers)).toEqual([1, SLOGANS.length]);
    expect(snapshots[1]?.heading).toBeCloseTo(snapshots[0]?.heading ?? NaN, 1);
    expect(snapshots[1]?.below).toBeCloseTo(snapshots[0]?.below ?? NaN, 1);
  });
}

test("the eJudge slogan keeps the highlighted phrase on the second line", async ({ page }) => {
  await mockSiteData(page);
  await page.goto("/");
  const slogan = page.locator(".slogan-layer").filter({ hasText: "Наконец-то" });
  const words = slogan.locator(".slogan-word");
  await expect(words).toHaveText(["Наконец-то", "красивый", "ejudge"]);
  await page.evaluate(() => globalThis.document.fonts.ready);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [first = 0, second, third] = await words.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLElement).offsetTop),
    );
    expect(second).toBeGreaterThan(first);
    expect(third).toBe(second);
  }
});

test("the phone hero fits the slogans and leaves 40px above Courses", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await mockSiteData(page);
  await page.goto("/");
  await expect(page.locator(".slogan-layer")).toHaveCount(SLOGANS.length);
  await page.evaluate(() => globalThis.document.fonts.ready);

  for (const width of [320, 327, 360, 390, 408]) {
    await page.setViewportSize({ width, height: 900 });
    const dimensions = await page.locator("[data-home-introduction-copy]").evaluate((copy) => {
      const heading = copy.querySelector("h1");
      const lines =
        heading === null ? 0 : Number(getComputedStyle(heading).lineHeight.replace(/px$/u, ""));
      const paragraphBottom = copy.querySelector("p")?.getBoundingClientRect().bottom ?? 0;
      const coursesTop =
        copy.ownerDocument.querySelector("#courses h2")?.getBoundingClientRect().top ?? 0;
      return {
        gap: coursesTop - paragraphBottom,
        overflow: [...copy.querySelectorAll(".slogan-layer")].some(
          (layer) => layer.scrollWidth > layer.clientWidth,
        ),
        rows: (heading?.getBoundingClientRect().height ?? 0) / lines,
      };
    });
    expect(dimensions.gap).toBeCloseTo(40, 2);
    expect(dimensions.overflow).toBe(false);
    expect(Math.round(dimensions.rows)).toBe(3);
  }
});

test("the desktop course cards clear the illustration across the two-column breakpoint", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await mockSiteData(page);
  await page.goto("/");
  const copy = page.locator("[data-home-introduction-copy]");
  for (const width of [1024, 1060, 1070, 1080, 1528]) {
    await page.setViewportSize({ width, height: 900 });
    const illustration = await box(page, '[aria-label="Пример страницы конспекта"] > :last-child');
    const card = await box(page, "#courses article");
    expect(card.y).toBeGreaterThan(illustration.y + illustration.height);
    expect(
      await copy.evaluate((node) =>
        Number(getComputedStyle(node).paddingBottom.replace(/px$/u, "")),
      ),
    ).toBeCloseTo(width < 1080 ? 58.8 : 0);
  }
});

test("the home page puts three courses above two and keeps every row full", async ({ page }) => {
  await mockSiteData(page);
  await page.goto("/");
  const cards = page.locator("#courses article");
  await expect(cards).toHaveCount(5);
  const courseLinks = await cards
    .locator("h3 a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(courseLinks).toEqual(["/algebra/", "/calculus/", "/discrete/", "/aiya/", "/cpp/"]);
  const layouts: readonly (readonly [width: number, rows: readonly number[]])[] = [
    [1440, [3, 2]],
    [800, [2, 2, 1]],
    [390, [1, 1, 1, 1, 1]],
  ];
  for (const [width, expected] of layouts) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await cards.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { left, right, top } = node.getBoundingClientRect();
        return { left: Math.round(left), right: Math.round(right), top: Math.round(top) };
      }),
    );
    const rows = Map.groupBy(boxes, (card) => card.top)
      .values()
      .toArray();
    expect(rows.map((row) => row.length)).toEqual(expected);
    // The rows end at the same edges whatever the number of cards.
    expect(new Set(rows.map((row) => row[0]?.left)).size).toBe(1);
    expect(new Set(rows.map((row) => row.at(-1)?.right)).size).toBe(1);
  }
});

test("docking chat switches the hero to one column and closing it restores the illustration", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockChat(page);
  await mockSiteData(page);
  await page.goto("/");
  const sheet = page.getByRole("img", { name: "Пример страницы конспекта" });
  const description = page.locator("[data-home-introduction-copy] p");
  await expect(sheet).toBeVisible();
  await page.getByTitle("Чат с ИИ").click();
  await expect(sheet).toBeHidden();
  await expect(description).toHaveCSS("width", "560px");
  await page.evaluate(() => {
    globalThis.document.documentElement.style.setProperty("--chat-preferred-width", "640px");
  });
  await expect(description).toHaveCSS("width", "560px");
  await page.getByTitle("Чат с ИИ").click();
  await expect(sheet).toBeVisible();
});

test("the desktop introduction starts at the top and keeps its layout while the slogan font loads", async ({
  page,
}) => {
  const font = Promise.withResolvers<undefined>();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(/hse-sans-700[^/]*\.woff2$/u, async (route) => {
    await font.promise;
    await route.continue();
  });
  await mockSiteData(page);
  const metrics = async () =>
    await page
      .locator("main section")
      .first()
      .evaluate((hero) => {
        const heading = hero.querySelector("h1");
        const paragraph = heading?.parentElement?.nextElementSibling;
        const sheet = hero.querySelector('[role="img"]');
        const courses = document.querySelector("#courses");
        const positions = [heading, paragraph, sheet, courses].map(
          (node) => node?.getBoundingClientRect().top,
        );
        return {
          positions,
          top:
            hero.getBoundingClientRect().top +
            Number(getComputedStyle(hero).paddingTop.replace(/px$/u, "")),
        };
      });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1 .slogan-layer")).toHaveCount(SLOGANS.length);
    const before = await metrics();
    expect(before.positions[0]).toBe(before.top);
    expect(before.positions[0]).toBe(before.positions[2]);
    font.resolve(undefined);
    await page.evaluate(() => globalThis.document.fonts.ready);
    expect(await metrics()).toEqual(before);
  } finally {
    font.resolve(undefined);
  }
});

test.describe("overlay scrollbars", () => {
  test.use(phone({ width: 390, height: 844 }));

  test("the page and nested panels keep the browser's overlay scrollbar", async ({
    browserName,
    page,
  }) => {
    await mockSiteData(page);
    await page.goto("/");
    await expect(page.locator("#courses")).toBeVisible();
    const root = page.locator("html");
    await expect(root).not.toHaveAttribute("data-scrollbars");
    await expect(root).not.toHaveAttribute("data-scroll-fade");
    expect(await root.evaluate((node) => innerWidth - node.clientWidth)).toBe(0);
    const panel = await addScrollPanel(page);
    expect(await panel.evaluate((node) => node.clientWidth)).toBe(200);
    expect(await panel.evaluate((node) => getComputedStyle(node).scrollbarWidth)).toBe("auto");
    // Firefox has no such pseudo-element and reports an empty width.
    expect(
      await panel.evaluate((node) => getComputedStyle(node, "::-webkit-scrollbar").width),
    ).toBe(browserName === "firefox" ? "" : "auto");
    await panel.evaluate((node) => {
      node.scrollTo(0, 100);
    });
    await expect(panel).toHaveJSProperty("scrollTop", 100);
    expect(await panel.evaluate((node) => node.getAnimations())).toHaveLength(0);
  });
});
