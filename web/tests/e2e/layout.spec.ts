import { expect, type Page, test } from "@playwright/test";

import { SLOGANS } from "#web/domain/slogans.ts";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test.use({
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--disable-gpu", "--disable-features=OverlayScrollbar"],
  },
});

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

test("the home page omits the counters and the separate eJudge card", async ({ page }) => {
  await mockSiteData(page);
  await page.goto("/");
  await expect(page.locator("#courses")).toBeVisible();
  await expect(page.locator("main section").first().locator("dl")).toHaveCount(0);
  await expect(page.locator('#courses a[href*="/ejudge"]')).toHaveCount(0);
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
    expect(snapshots[1]?.heading).toBe(snapshots[0]?.heading);
    expect(snapshots[1]?.below).toBe(snapshots[0]?.below);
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
    expect(dimensions.gap).toBe(40);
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
    await expect(copy).toHaveCSS("padding-bottom", width < 1080 ? "58.8px" : "0px");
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

async function gutterPixels(
  page: Page,
  { x, y, height }: { readonly x: number; readonly y: number; readonly height: number },
) {
  const shot = await page.screenshot();
  return await page.locator("body").evaluate(
    async (body, { png, x, y, height }) => {
      const image = body.ownerDocument.createElement("img");
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = body.ownerDocument.createElement("canvas");
      canvas.width = 1;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("Cannot sample the scrollbar pixels");
      }
      context.drawImage(image, x, y, 1, height, 0, 0, 1, height);
      return [...context.getImageData(0, 0, 1, height).data];
    },
    { png: shot.toString("base64"), x, y, height },
  );
}

const addScrollPanel = async (page: Page) => {
  await page.locator("body").evaluate((body) => {
    const panel = body.ownerDocument.createElement("div");
    panel.id = "scroll-probe";
    panel.style.cssText =
      "position:fixed;top:100px;left:100px;z-index:100;height:180px;width:200px;overflow:auto;background:var(--paper)";
    const content = body.ownerDocument.createElement("div");
    content.style.height = "500px";
    panel.append(content);
    body.append(panel);
  });
  return page.locator("#scroll-probe");
};

test.describe("overlay scrollbars", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("the page and nested panels keep the browser's overlay scrollbar", async ({ page }) => {
    await mockSiteData(page);
    await page.goto("/");
    await expect(page.locator("#courses")).toBeVisible();
    const root = page.locator("html");
    await expect(root).not.toHaveAttribute("data-scrollbars");
    await expect(root).not.toHaveAttribute("data-scroll-fade");
    expect(await root.evaluate((node) => innerWidth - node.clientWidth)).toBe(0);
    const panel = await addScrollPanel(page);
    expect(await panel.evaluate((node) => node.clientWidth)).toBe(200);
    expect(
      await panel.evaluate((node) => getComputedStyle(node, "::-webkit-scrollbar").width),
    ).toBe("auto");
    await panel.evaluate((node) => {
      node.scrollTo(0, 100);
    });
    await expect(panel).toHaveJSProperty("scrollTop", 100);
    expect(await panel.evaluate((node) => node.getAnimations())).toHaveLength(0);
  });
});

test.describe("classic scrollbars", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`the ${theme} scrollbar appears on wheel and fades without shifting the page or a nested panel`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockSiteData(page);
      await page.goto("/");
      const root = page.locator("html");
      await expect(root).toHaveAttribute("data-scrollbars", "classic");
      await expect(root).toHaveAttribute("data-theme", theme);
      const courses = page.locator("#courses");
      await expect(courses).toBeVisible();
      const pageGeometry = async () =>
        await courses.evaluate((node) => {
          const { x, width } = node.getBoundingClientRect();
          return { x, width, gutter: innerWidth - document.documentElement.clientWidth };
        });
      const initial = await pageGeometry();
      expect(initial.gutter).toBe(8);
      const viewport = page.viewportSize();
      if (viewport === null) {
        throw new Error("Missing viewport");
      }
      const rootSample = { x: viewport.width - 4, y: 80, height: viewport.height - 160 };
      const idlePage = await gutterPixels(page, rootSample);
      await page.mouse.move(400, 400);
      await page.mouse.wheel(0, 230);
      await expect
        .poll(async () => await page.evaluate(() => globalThis.scrollY))
        .toBeGreaterThan(0);
      await expect.poll(async () => await gutterPixels(page, rootSample)).not.toEqual(idlePage);
      expect(await pageGeometry()).toEqual(initial);
      await expect.poll(async () => await gutterPixels(page, rootSample)).toEqual(idlePage);
      expect(await pageGeometry()).toEqual(initial);

      const panel = await addScrollPanel(page);
      const panelSample = { x: 296, y: 100, height: 180 };
      const idlePanel = await gutterPixels(page, panelSample);
      await page.mouse.move(150, 150);
      await page.mouse.wheel(0, 85);
      await expect
        .poll(async () => await panel.evaluate((node) => node.scrollTop))
        .toBeGreaterThan(0);
      await expect.poll(async () => await gutterPixels(page, panelSample)).not.toEqual(idlePanel);
      expect(await panel.evaluate((node) => node.clientWidth)).toBe(192);
      expect(await gutterPixels(page, rootSample)).toEqual(idlePage);
      await expect.poll(async () => await gutterPixels(page, panelSample)).toEqual(idlePanel);
      expect(await panel.evaluate((node) => node.clientWidth)).toBe(192);
    });
  }
});
