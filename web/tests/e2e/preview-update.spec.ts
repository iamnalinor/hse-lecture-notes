import { expect, test } from "@playwright/test";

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
    await page.goto("./");
    const button = page.getByRole("button", { name: "Обновить", exact: true });
    const text = page.getByRole("status").filter({ hasText: "Мы кое-что поменяли" });
    await expect(button).toBeVisible();
    await expect(text).toBeVisible();
    await page.evaluate(() => globalThis.document.fonts.ready);

    const geometry = async () =>
      await button.evaluate((control) => {
        const row = control.parentElement;
        const message = row?.querySelector('[role="status"]')?.firstChild;
        const label = control.lastChild;
        if (row === null || message === null || message === undefined || label === null) {
          throw new Error("Missing update banner content");
        }
        const range = new Range();
        const [labelRects, messageRects] = [label, message].map((node) => {
          range.selectNodeContents(node);
          return [...range.getClientRects()].map((rect) => rect.toJSON() as unknown);
        });
        const header = control.ownerDocument.querySelector("[data-top-bar-row]");
        return {
          button: control.getBoundingClientRect().toJSON() as unknown,
          header: header?.getBoundingClientRect().toJSON() as unknown,
          label: labelRects,
          message: messageRects,
          row: row.getBoundingClientRect().toJSON() as unknown,
        };
      });

    const before = await geometry();
    await page.screenshot({
      clip: { x: 0, y: 0, width, height: 180 },
      path: info.outputPath("before.png"),
    });
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button.locator('span[aria-hidden="true"] > span')).toBeVisible();
    await expect(text).toContainText("загружается новая версия");
    expect(await geometry()).toEqual(before);
    await page.screenshot({
      clip: { x: 0, y: 0, width, height: 180 },
      path: info.outputPath("updating.png"),
    });
  });
}
