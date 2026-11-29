import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright-core";

import { OG_IMAGE_SIZE } from "../../src/domain/seo.ts";
import { type Card, cardHtml } from "./card.ts";

type Image = { readonly card: Card; readonly output: URL };

const TITLE_LINE_LIMIT = 4;

export const fitHeading = async (page: Page): Promise<void> => {
  const title = page.locator("h1");
  const isWithinLimit = await title.evaluate((heading, lineLimit) => {
    const { style } = heading;
    let size = Number(getComputedStyle(heading).fontSize.replace("px", ""));
    const canFit = (): boolean => heading.getBoundingClientRect().height <= size * lineLimit;
    while (size > 54 && !canFit()) {
      size -= 2;
      style.fontSize = `${String(size)}px`;
    }
    return canFit();
  }, TITLE_LINE_LIMIT);
  if (isWithinLimit) {
    return;
  }
  await title.evaluate((heading, lineLimit) => {
    const maxHeight = Number(getComputedStyle(heading).lineHeight.replace("px", "")) * lineLimit;
    const original = heading.textContent.trim();
    const hasFittingPrefix = (end: number): boolean => {
      let prefix = original.slice(0, end).trimEnd();
      while (/[.,:;!?…–—-]$/u.test(prefix)) {
        prefix = prefix.slice(0, -1).trimEnd();
      }
      heading.replaceChildren(`${prefix}…`);
      return heading.getBoundingClientRect().height <= maxHeight;
    };
    const [firstWord = ""] = original.split(" ", 1);
    const graphemeEnds = Array.from(new Intl.Segmenter().segment(firstWord), ({ index }) => index);
    const wordEnds = Array.from(original.matchAll(/ +/gu), ({ index }) => index);
    for (const end of [...graphemeEnds, ...wordEnds].toReversed()) {
      if (hasFittingPrefix(end)) {
        return;
      }
    }
  }, TITLE_LINE_LIMIT);
};

const renderCard = async (page: Page, file: string, { card, output }: Image): Promise<void> => {
  await writeFile(file, cardHtml(card));
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction("document.fonts.status === 'loaded'");
  if (card.isDocument === true) {
    await fitHeading(page);
  }
  await page.screenshot({ path: fileURLToPath(output) });
};

export const renderCards = async (images: readonly Image[]): Promise<void> => {
  if (images.length === 0) {
    return;
  }
  const workDir = await mkdtemp(path.join(tmpdir(), "og-images-"));
  try {
    const executablePath = process.env["PLAYWRIGHT_CHROMIUM"];
    const browser = await chromium.launch({
      args: ["--disable-lcd-text"],
      ...(executablePath !== undefined && { executablePath }),
    });
    try {
      const page = await browser.newPage({ viewport: OG_IMAGE_SIZE });
      for (const [index, image] of images.entries()) {
        await renderCard(page, path.join(workDir, `${String(index)}.html`), image);
      }
    } finally {
      await browser.close();
    }
  } finally {
    await rm(workDir, { force: true, recursive: true });
  }
};
