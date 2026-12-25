import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MARKS = "hse_screen:pud_marks:algebra";

/** The next page of the tab after the site has loaded itself again. */
const reload = async () => {
  sessionStorage.setItem("hse_site_reload", "true");
  vi.resetModules();
  return {
    ...(await import("#web/shared/grading/kept.ts")),
    ...(await import("#web/shared/grading/student.ts")),
  };
};

describe("kept marks after the site reloads itself", () => {
  beforeEach(async () => {
    const { fillCalculator, saveStudent } = await reload();
    saveStudent({ group: "БПИ261", name: "Примеров Афанасий" });
    fillCalculator("algebra", { isExamTaken: false, marks: { "КР-1": 7 }, stage: "1-2" });
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("stay with the same student", async () => {
    await reload();
    expect(sessionStorage.getItem(MARKS)).toBe('{"1-2":{"КР-1":7}}');
  });

  it("are gone when another tab has changed the student", async () => {
    localStorage.setItem("hse_grades_owner", "changed");
    await reload();
    expect(sessionStorage.getItem(MARKS)).toBeNull();
  });
});
