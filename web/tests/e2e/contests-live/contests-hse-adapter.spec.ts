import { expect, test } from "@playwright/test";

import { loginContestAccount } from "./support/login.ts";
import { runSync } from "./support/processes.ts";
import { seedContest } from "./support/seed.ts";

const ejudgeAccessLog = (): string =>
  // The container logs every request line to stdout (query strings omitted by its log filter).
  runSync({ args: ["logs", "hse-contests-ejudge"], command: "docker", cwd: process.cwd() }).out;

test("the HSE adapter tries /hse/ on the stand origin and falls back without breaking the screen", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const adapterWarnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning") {
      adapterWarnings.push(message.text());
    }
  });

  await loginContestAccount(page);
  const full = seedContest("BJ Full");
  await page.getByText(full.name, { exact: true }).click();

  // The adapter matched the stand origin, tried to read the HSE stream page and reported the failure itself.
  await expect
    .poll(() => adapterWarnings.join("\n").includes("Unable to load the HSE stream catalog."), {
      timeout: 30_000,
    })
    .toBe(true);
  expect(ejudgeAccessLog()).toContain("GET /hse/");

  // The fallback: the native title and every seeded problem, with no error screen in between.
  await expect(
    page.getByRole("link", { name: `${full.id} · ${full.name}`, exact: true }),
  ).toBeVisible();
  const taskList = page.getByRole("complementary", { name: "Задачи" });
  for (const problem of full.problems) {
    // The accessible name grows a verdict chip after submissions; the problem name stays a unique part.
    await expect(taskList.getByRole("button", { name: problem.name })).toBeVisible({
      timeout: 30_000,
    });
  }
  await expect(page.getByText("Не удалось", { exact: false })).toHaveCount(0);
});
