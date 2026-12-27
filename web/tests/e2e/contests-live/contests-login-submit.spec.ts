import { expect, test } from "@playwright/test";

import { loginContestAccount } from "./support/login.ts";
import { seedContest } from "./support/seed.ts";

// The seeded solution for problem A ("A+B"): a per-run comment avoids ERR_DUPLICATE_SUBMIT on reused stands or retries.
const makeSolutionC = (): string =>
  `/* e2e-${String(Date.now())} */\n#include <stdio.h>\nint main(void) { int a, b; scanf("%d%d", &a, &b); printf("%d\\n", a + b); }`;

test("bj-alice signs in, opens a seeded task and gets the OK verdict without a reload", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await loginContestAccount(page);
  // `performance.timeOrigin` is unique per document load and survives in-page navigation only.
  const documentOrigin = async (): Promise<number> =>
    await page.evaluate(() => globalThis.performance.timeOrigin);
  const originAtLogin = await documentOrigin();

  const full = seedContest("BJ Full");
  const header = page.locator("header[data-header-mode=contests]");
  await page.getByRole("link", { name: full.name, exact: true }).click();
  const contestPath = (): string => new URL(page.url()).pathname;
  await expect
    .poll(
      () =>
        contestPath() === `/ejudge/contests/${full.id}` ||
        contestPath().startsWith(`/ejudge/contests/${full.id}/`),
    )
    .toBe(true);

  // Inside the contest the section's header slot shows the contest tabs and the account menu.
  await expect(header.getByRole("navigation").first()).toBeVisible({ timeout: 30_000 });
  await expect(header.getByText("bj-alice").first()).toBeVisible();

  // Every seeded problem of the contest is reachable from the workspace's task list.
  const taskList = page.getByRole("complementary", { name: "Задачи" });
  for (const problem of full.problems) {
    // The accessible name grows a verdict chip after submissions; the problem name stays a unique part.
    await expect(taskList.getByRole("button", { name: problem.name })).toBeVisible({
      timeout: 30_000,
    });
  }
  const task = full.problems[0];
  if (task === undefined) {
    throw new Error("the seeded contest has no problems");
  }
  await taskList.getByRole("button", { name: task.name }).click();

  const editor = page.locator(".monaco-editor .view-lines");
  await expect(editor).toBeVisible({ timeout: 60_000 });

  // Read the run count before submitting so a reused stand or CI retry cannot pass on a stale verdict.
  const runsTab = page.getByRole("tab", { name: /Посылки/u });
  const runsCount = async (): Promise<number> => {
    const label = (await runsTab.innerText()).trim();
    const match = /\d+/u.exec(label);
    return match === null ? 0 : Number(match[0]);
  };
  const runsBefore = await runsCount();
  await runsTab.click();
  const runsPanel = page.getByRole("tabpanel", { name: /Посылки/u });
  await expect(runsPanel).toBeVisible({ timeout: 30_000 });

  await editor.click();
  // The editor may hold a template or a draft: replace its whole content with the seeded solution.
  // Monaco chooses its keymap from the browser user agent, which can differ from the host.
  const isMac = await page.evaluate(() => globalThis.navigator.userAgent.includes("Macintosh"));
  await page.keyboard.press(isMac ? "Meta+a" : "Control+a");
  const solution = makeSolutionC();
  const lines = solution.split("\n");
  // Line by line, as a person types: Firefox splits a multi-line insert into several input events.
  for (const [index, line] of lines.entries()) {
    if (index > 0) {
      await page.keyboard.press("Enter");
    }
    await page.keyboard.insertText(line);
  }
  await expect(editor.locator(".view-line")).toHaveText(lines);

  await page.getByRole("button", { name: "Отправить", exact: true }).click();

  // eJudge judges through the relay; the new run and its OK verdict arrive in the open page, no reload in between.
  await expect.poll(runsCount, { timeout: 60_000 }).toBe(runsBefore + 1);
  await expect(runsPanel.getByText("OK", { exact: true }).first()).toBeVisible({
    timeout: 120_000,
  });
  expect(await documentOrigin(), "the page survived until the verdict").toBe(originAtLogin);
});
