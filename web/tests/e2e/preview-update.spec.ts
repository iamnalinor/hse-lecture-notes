import { expect, type Locator, test } from "@playwright/test";

const bannerGeometry = async (button: Locator) =>
  await button.evaluate((control) => {
    const row = control.parentElement;
    const message = row?.querySelector('[role="status"]')?.firstChild;
    const label = control.lastChild;
    if (row === null || message === null || message === undefined || label === null) {
      throw new Error("Missing update banner content");
    }

    const readLines = (node: ChildNode) => {
      const range = control.ownerDocument.createRange();
      range.selectNodeContents(node);
      return Array.from(range.getClientRects(), ({ x, y, width, height }) => ({
        x,
        y,
        width,
        height,
      }));
    };
    const { bottom, left, right, top, width } = control.getBoundingClientRect();
    const header = control.ownerDocument.querySelector("[data-top-bar-row]");
    const rowBounds = row.getBoundingClientRect();
    // The rotate icon while idle, the spinner in its place while the new version loads.
    const glyph = control.firstElementChild;
    return {
      button: { bottom, left, right, top, width },
      headerTop: header?.getBoundingClientRect().top,
      label: readLines(label),
      message: readLines(message),
      rowRight: rowBounds.right,
      glyphLeft: glyph?.getBoundingClientRect().left,
    };
  });

for (const width of [320, 390, 1440]) {
  test(`${String(width)} px: the update control keeps its center while waiting for the worker`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.addInitScript(() => {
      // A newer worker is waiting. Leave it there so the click can show its loading feedback.
      const waiting = Object.assign(new EventTarget(), { postMessage: () => undefined });
      const registration = Object.assign(new EventTarget(), {
        installing: null,
        update: () => Promise.resolve(),
        waiting,
      });
      const workers = Object.assign(new EventTarget(), {
        controller: {
          postMessage: (_message: unknown, [reply]: readonly MessagePort[]) =>
            reply?.postMessage(false),
        },
        register: () => Promise.resolve(registration),
        startMessages: () => undefined,
      });
      Object.defineProperty(navigator, "serviceWorker", { value: workers });
    });
    await page.route("https://www.googletagmanager.com/**", async (route) => {
      await route.abort();
    });
    await page.goto("./");
    const button = page.getByRole("button", { name: "Обновить", exact: true });
    const text = page.getByRole("status").filter({ hasText: "Мы кое-что поменяли" });
    await expect(button).toBeVisible();
    await expect(text).toBeVisible();
    await page.evaluate(() => globalThis.document.fonts.ready);

    const before = await bannerGeometry(button);
    await page.screenshot({
      clip: { x: 0, y: 0, width, height: 180 },
      path: info.outputPath("before.png"),
    });
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button.locator(':scope > span[aria-hidden="true"]')).toBeVisible();
    await expect(text).toContainText("загружается новая версия");
    const during = await bannerGeometry(button);
    await page.screenshot({
      clip: { x: 0, y: 0, width, height: 180 },
      path: info.outputPath("updating.png"),
    });

    const [idleLabel] = before.label;
    const [loadingLabel] = during.label;
    if (
      idleLabel === undefined ||
      loadingLabel === undefined ||
      before.glyphLeft === undefined ||
      during.glyphLeft === undefined
    ) {
      throw new Error("Missing update banner text geometry");
    }
    // Icon and label are centered together, and the spinner takes the icon's place: nothing moves.
    const buttonCenter = (before.button.left + before.button.right) / 2;
    const contentCenter = (before.glyphLeft + idleLabel.x + idleLabel.width) / 2;
    expect.soft(before.label).toHaveLength(1);
    expect.soft(during.label).toHaveLength(1);
    expect.soft(contentCenter).toBeCloseTo(buttonCenter, 0);
    expect
      .soft(before.button.width - (idleLabel.x + idleLabel.width - before.glyphLeft))
      .toBeCloseTo(32, 0);
    expect.soft(during.glyphLeft).toBeCloseTo(before.glyphLeft, 0);
    expect.soft(loadingLabel.x).toBeCloseTo(idleLabel.x, 0);
    expect.soft(during.message).toEqual(before.message);
    expect.soft(during.button.left).toBe(before.button.left);
    expect.soft(during.button.right).toBe(before.button.right);
    const messageRight = Math.max(...during.message.map((line) => line.x + line.width));
    expect.soft(during.button.left - messageRight).toBeGreaterThanOrEqual(16);
    expect.soft(during.rowRight - during.button.right).toBeGreaterThanOrEqual(16);
    expect.soft(during.button.top).toBe(before.button.top);
    expect.soft(during.button.bottom).toBe(before.button.bottom);
    expect.soft(during.headerTop).toBe(before.headerTop);
  });
}
