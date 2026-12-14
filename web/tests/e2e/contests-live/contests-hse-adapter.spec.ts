import { expect, test } from "@playwright/test";

import { loginContestAccount } from "./support/login.ts";
import { runSync } from "./support/processes.ts";
import { seedContest } from "./support/seed.ts";

const ejudgeHseRequestCount = (): number => {
  // The container logs every request line to stdout (query strings omitted by its log filter).
  const logs = runSync({
    args: ["logs", "hse-contests-ejudge"],
    command: "docker",
    cwd: process.cwd(),
  });
  if (!logs.isOk) {
    throw new Error(`docker logs hse-contests-ejudge failed: ${logs.out}`);
  }
  return logs.out.split("GET /hse/").length - 1;
};

test("the HSE adapter tries /hse/ on the stand origin and falls back without breaking the screen", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const hseRequestsBefore = ejudgeHseRequestCount();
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
  expect(ejudgeHseRequestCount()).toBeGreaterThan(hseRequestsBefore);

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
