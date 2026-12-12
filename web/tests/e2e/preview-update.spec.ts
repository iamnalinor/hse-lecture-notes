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
    return {
      button: { bottom, left, right, top, width },
      headerTop: header?.getBoundingClientRect().top,
      label: readLines(label),
      message: readLines(message),
      rowCenter: rowBounds.x + rowBounds.width / 2,
    };
  });

for (const width of [320, 390, 1440]) {
  test(`${String(width)} px: the update control stays in place while waiting for the worker`, async ({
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

    const [label] = before.label;
    const [firstLine] = before.message;
    if (label === undefined || firstLine === undefined) {
      throw new Error("Missing update banner text geometry");
    }
    expect.soft(before.label).toHaveLength(1);
    expect
      .soft(label.x + label.width / 2)
      .toBeCloseTo(before.button.left + before.button.width / 2, 0);
    expect.soft((firstLine.x + before.button.right) / 2).toBeCloseTo(before.rowCenter, 0);
    expect.soft(during.message).toEqual(before.message);
    expect.soft(during.label).toEqual(before.label);
    expect.soft(during.button.right).toBe(before.button.right);
    expect.soft(during.button.top).toBe(before.button.top);
    expect.soft(during.button.bottom).toBe(before.button.bottom);
    expect.soft(during.headerTop).toBe(before.headerTop);
    expect(before.button.left - during.button.left).toBe(22);
  });
}
