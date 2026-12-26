import { expect, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const synopsis = "Алгоритм со сравнением промежуточного результата и кратким объяснением правила. "
  .repeat(2)
  .trim();

test("fills the second search line with the next word before fading at the edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSiteData(page);
  await page.route("**/data/search.json", async (route) => {
    await route.fulfill({
      json: [
        {
          anchor: "section",
          course: "algebra",
          doc: "01_test",
          heading: "Алгоритм и результаты",
          lecture: 1,
          text: synopsis,
        },
        {
          anchor: "short",
          course: "algebra",
          doc: "01_test",
          heading: "Алгоритм",
          lecture: 1,
          text: "Алгоритм",
        },
      ],
    });
  });
  await page.goto("/");
  await page.getByRole("combobox", { name: "Поиск по конспектам" }).fill("Алгоритм");

  const results = page.locator("#search-results");
  const long = results.locator('[data-fade-lines="2"]').filter({ hasText: "со сравнением" });
  const short = results.locator('[data-fade-lines="2"]').filter({ hasNotText: "со сравнением" });
  const tail = long.locator("[data-fade-tail]");
  await expect(tail).toHaveAttribute("data-fade-word");
  // Browsers wrap the lines differently: read the word after the last visible one from the page itself.
  const nextWord = await long.evaluate((box) => {
    const { bottom } = box.getBoundingClientRect();
    const lineHeight = Number(getComputedStyle(box).lineHeight.replace("px", ""));
    const tailLeft = box.querySelector("[data-fade-tail]")?.getBoundingClientRect().left ?? 0;
    // The tail starts a space after the last visible word: step back over the space, into the word.
    const caret = document.caretPositionFromPoint(tailLeft - 6, bottom - lineHeight / 2);
    if (caret === null) {
      throw new Error("No text at the end of the second line");
    }
    const hidden = document.createRange();
    hidden.selectNodeContents(box);
    hidden.setStart(caret.offsetNode, caret.offset);
    return /\s(\S+)/u.exec(hidden.toString())?.[1] ?? "";
  });
  expect(nextWord).not.toBe("");
  await expect(tail).toHaveAttribute("data-fade-word", nextWord);
  await expect(tail).toHaveAttribute("aria-hidden", "true");
  await expect(long.locator("mark").first()).toHaveText("Алгоритм");
  expect(await long.textContent()).toBe(synopsis);
  const measured = await long.evaluate((box) => ({
    fadeEnd: getComputedStyle(box).getPropertyValue("--overflow-fade-end"),
    mask: getComputedStyle(box).maskImage,
    width: box.clientWidth,
    height: box.clientHeight,
    lineHeight: Number(getComputedStyle(box).lineHeight.replace("px", "")),
  }));
  expect(measured.fadeEnd).toBe(`${String(measured.width)}px`);
  expect(measured.height).toBeCloseTo(measured.lineHeight * 2, 0);
  expect(measured.mask).toContain("linear-gradient");
  await expect(short.locator("[data-fade-tail]")).not.toHaveAttribute("data-fade-word");
  await expect(short).toHaveCSS("mask-image", "none");
});
