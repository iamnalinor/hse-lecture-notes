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

  it("are gone when another tab has forgotten the student", async () => {
    localStorage.removeItem("hse_grades_student");
    await reload();
    expect(sessionStorage.getItem(MARKS)).toBeNull();
  });

  it("are gone when another tab has changed the student", async () => {
    localStorage.setItem(
      "hse_grades_student",
      JSON.stringify({ group: "БПИ261", name: "Другой Олег", since: "1" }),
    );
    await reload();
    expect(sessionStorage.getItem(MARKS)).toBeNull();
  });

  it("are not written for a student the storage refused", async () => {
    const { fillCalculator, saveStudent } = await reload();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    saveStudent({ group: "БПИ261", name: "Другой Олег" });
    setItem.mockRestore();
    fillCalculator("algebra", { isExamTaken: false, marks: { "КР-1": 3 }, stage: "1-2" });
    expect(localStorage.getItem("hse_grades_student")).toBeNull();
    expect(sessionStorage.getItem(MARKS)).toBeNull();
  });
});
