import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const LECTURE = "/algebra/01_test/";

/** A long proof (a disclosure that folds with a height animation), then running text. */
const openLecture = async (page: Page): Promise<void> => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          algebra: [
            { date: "2026-09-03", lecture: 1, title: "Тестовая лекция", week_id: "01_test" },
          ],
        },
      },
    }),
  );
  await page.route("**/data/algebra/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        kind: "notes",
        lecture: 1,
        title: "Тестовая лекция",
        toc: [{ id: "section", level: 1, text: "Раздел" }],
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      body: `<section id="section"><h2>Раздел</h2>
        <div class="nb-proof"><p><em>Доказательство.</em> ${"Слово доказательства. ".repeat(40)}</p></div>
        <p>${"Слово первого абзаца после доказательства. ".repeat(40)}</p>
        <p>${"Слово второго абзаца после доказательства. ".repeat(40)}</p>
      </section>`,
      contentType: "text/html",
    }),
  );
  await page.goto(LECTURE);
  await expect(page.locator("details summary")).toBeVisible();
};

test.use({ colorScheme: "light", reducedMotion: "no-preference" });

test("folding and unfolding a proof never narrows the paragraphs after it", async ({ page }) => {
  await openLecture(page);
  /** The paragraphs after the proof and the proof itself, measured in one animation frame. */
  type Sample = {
    readonly column: number;
    readonly heights: readonly number[];
    readonly proof: number;
    readonly widths: readonly number[];
  };
  // Materialize the paragraphs before sampling. WebKit otherwise reports the
  // offscreen content-visibility placeholder until the first fold.
  await page.locator("#section > p").last().scrollIntoViewIfNeeded();
  // The scroll only asks for them: until WebKit renders a paragraph, its box is the placeholder.
  await expect
    .poll(() =>
      page
        .locator("#section > p")
        .evaluateAll((paragraphs) =>
          paragraphs.every((paragraph) =>
            paragraph.checkVisibility({ contentVisibilityAuto: true }),
          ),
        ),
    )
    .toBe(true);
  // A web font that arrives later re-wraps the paragraphs by itself.
  await page.evaluate(async () => await globalThis.document.fonts.ready);
  await page.locator("details").evaluate((proof) => {
    const section = proof.parentElement;
    if (section === null) {
      throw new Error("the proof is not inside a section");
    }
    const paragraphs = [...section.querySelectorAll(":scope > p")];
    if (paragraphs.length !== 2) {
      throw new Error("two paragraphs must follow the proof");
    }
    const samples: Sample[] = [];
    Object.assign(globalThis, { foldSamples: samples });
    const loop = () => {
      const boxes = paragraphs.map((paragraph) => paragraph.getBoundingClientRect());
      samples.push({
        column: section.clientWidth,
        heights: boxes.map((box) => box.height),
        proof: proof.getBoundingClientRect().height,
        widths: boxes.map((box) => box.width),
      });
      globalThis.requestAnimationFrame(loop);
    };
    globalThis.requestAnimationFrame(loop);
  });
  const details = page.locator("details");
  const summary = page.locator("details summary");
  const openHeight = (await details.boundingBox())?.height ?? 0;
  const foldedHeight = (await summary.boundingBox())?.height ?? 0;
  for (const isOpen of [false, true, false]) {
    await summary.click();
    await expect(details).toHaveJSProperty("open", isOpen);
    // The fold is a height animation of 250 ms: wait for its end, not for a fixed time.
    await expect
      .poll(async () => (await details.boundingBox())?.height ?? 0)
      .toBeCloseTo(isOpen ? openHeight : foldedHeight, 0);
  }
  const samples = await page.evaluate(
    () => (globalThis as unknown as { foldSamples: readonly Sample[] }).foldSamples,
  );
  // The folds were seen mid-way, not as one jump from open to folded. A browser that cannot animate
  // to `auto` (Firefox) folds the proof at once.
  const isAnimated = await page
    .locator("html")
    .evaluate((node) => "interpolateSize" in getComputedStyle(node));
  expect(
    samples.some((sample) => sample.proof > foldedHeight + 1 && sample.proof < openHeight - 1),
  ).toBe(isAnimated);
  // Every block of the notes is a formatting context (`content-visibility: auto`): a float escaping
  // the folding proof would push the paragraphs aside for a few frames and re-wrap their lines.
  const [first] = samples;
  if (first === undefined) {
    throw new Error("no animation frame was sampled");
  }
  const narrowed = samples.flatMap((sample) =>
    sample.widths
      .filter((width) => Math.abs(width - sample.column) >= 0.5)
      .map((width) => Math.round((width - sample.column) * 1000) / 1000),
  );
  expect(narrowed).toEqual([]);
  const rewrapped = samples.filter((sample) =>
    // Firefox rounds a height by the position of its box; a re-wrap changes it by a whole line.
    sample.heights.some((height, index) => Math.abs(height - (first.heights[index] ?? 0)) >= 0.5),
  );
  expect(rewrapped).toEqual([]);
});
