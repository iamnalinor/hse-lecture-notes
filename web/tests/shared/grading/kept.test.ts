import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "hse_grades_calculators";
const STUDENT = "hse_grades_student";
const PRIMEROV = { group: "БПИ261", name: "Примеров Афанасий" };
const FILLED = { isExamTaken: true, marks: { "КР-1": 7.25 }, stage: "1-2" };

/** The next visit: nothing is left in memory. */
const visit = async () => {
  sessionStorage.clear();
  vi.resetModules();
  return {
    ...(await import("#web/shared/grading/kept.ts")),
    ...(await import("#web/shared/grading/student.ts")),
  };
};
type Site = Awaited<ReturnType<typeof visit>>;

const marksOn = (site: Site) => renderHook(() => site.useKeptMarks("algebra")).result.current[0];
const pickOn = (site: Site) => renderHook(() => site.useKeptPick("algebra")).result.current;

const changeStudentElsewhere = () => {
  localStorage.setItem(STUDENT, JSON.stringify({ ...PRIMEROV, name: "Другой Олег", since: "1" }));
};

describe("marks of the calculators", () => {
  beforeEach(async () => {
    localStorage.clear();
    const { fillCalculator, saveStudent } = await visit();
    saveStudent(PRIMEROV);
    fillCalculator("algebra", FILLED);
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("are there on the next visit, and the semester is the current one again", async () => {
    const site = await visit();
    expect(marksOn(site)).toEqual({ "1-2": { "КР-1": 7.25 } });
    expect(pickOn(site)).toMatchObject({ semester: undefined, withExam: ["1-2"] });
  });

  it("are replaced by the marks of the sheets, other courses and semesters stay", async () => {
    const site = await visit();
    site.fillCalculator("calculus", FILLED);
    site.fillCalculator("algebra", { ...FILLED, stage: "3-4" });
    site.fillCalculator("algebra", { isExamTaken: false, marks: { "КР-1": 8 }, stage: "1-2" });
    const next = await visit();
    expect(marksOn(next)).toEqual({ "1-2": { "КР-1": 8 }, "3-4": { "КР-1": 7.25 } });
    expect(pickOn(next).withExam).toEqual(["3-4"]);
    expect(localStorage.getItem(KEY)).toContain("calculus");
  });

  it("are gone with the student", async () => {
    const { saveStudent } = await visit();
    saveStudent(undefined);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(marksOn(await visit())).toEqual({});
  });

  it("are not shown to a student set by another tab", async () => {
    changeStudentElsewhere();
    expect(marksOn(await visit())).toEqual({});
  });

  it("do not overwrite the record when another tab has just changed the student", async () => {
    const { fillCalculator } = await visit();
    const before = localStorage.getItem(KEY);
    changeStudentElsewhere();
    fillCalculator("algebra", { ...FILLED, marks: { "КР-1": 1 } });
    expect(localStorage.getItem(KEY)).toBe(before);
  });

  it("do not overwrite another course changed in a tab this one has not heard of", async () => {
    const stale = await visit();
    const other = await visit();
    other.fillCalculator("calculus", FILLED);
    stale.fillCalculator("algebra", { ...FILLED, marks: { "КР-1": 9 } });
    const { result } = renderHook(() => stale.useKeptMarks("calculus"));
    expect(result.current[0]).toEqual({ "1-2": { "КР-1": 7.25 } });
    expect(marksOn(await visit())).toEqual({ "1-2": { "КР-1": 9 } });
  });

  it("do not overwrite another semester or mark of the same course changed in such a tab", async () => {
    const stale = await visit();
    const other = await visit();
    other.fillCalculator("algebra", { ...FILLED, stage: "3-4" });
    const elsewhere = renderHook(() => other.useKeptMarks("algebra"));
    const here = renderHook(() => stale.useKeptMarks("algebra"));
    act(() => {
      elsewhere.result.current[1]("1-2", "ИДЗ", 5);
      here.result.current[1]("1-2", "КР-1", 9);
    });
    const next = await visit();
    expect(marksOn(next)).toEqual({ "1-2": { ИДЗ: 5, "КР-1": 9 }, "3-4": { "КР-1": 7.25 } });
    expect(pickOn(next).withExam).toEqual(["1-2", "3-4"]);
  });

  it("follow a change made in another tab", async () => {
    const site = await visit();
    const { result } = renderHook(() => site.useKeptMarks("algebra"));
    localStorage.setItem(KEY, (localStorage.getItem(KEY) ?? "").replace("7.25", "9"));
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });
    expect(result.current[0]).toEqual({ "1-2": { "КР-1": 9 } });
  });

  it("go with the semester when another tab changes the student", async () => {
    const site = await visit();
    site.fillCalculator("algebra", FILLED);
    // Picked before the site reloaded itself: this page has not read it yet.
    sessionStorage.setItem("hse_screen:pud_semester:calculus", JSON.stringify("1-2"));
    const { result } = renderHook(() => site.useKeptPick("algebra"));
    expect(result.current.semester).toBe("1-2");
    changeStudentElsewhere();
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: STUDENT }));
    });
    expect(result.current).toMatchObject({ semester: undefined, withExam: [] });
    const other = renderHook(() => site.useKeptPick("calculus"));
    expect(other.result.current.semester).toBeUndefined();
  });

  it("go when the page comes back from the back-forward cache to another student", async () => {
    const site = await visit();
    const student = renderHook(() => site.useStudent());
    const { result } = renderHook(() => site.useKeptMarks("algebra"));
    expect(result.current[0]).toEqual({ "1-2": { "КР-1": 7.25 } });
    changeStudentElsewhere();
    act(() => {
      globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(student.result.current?.name).toBe("Другой Олег");
    expect(result.current[0]).toEqual({});
  });

  it("stay after the back-forward cache when the storage has refused the student", async () => {
    const site = await visit();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    site.saveStudent({ ...PRIMEROV, name: "Другой Олег" });
    site.fillCalculator("algebra", FILLED);
    setItem.mockRestore();
    const student = renderHook(() => site.useStudent());
    act(() => {
      globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(student.result.current?.name).toBe("Другой Олег");
    expect(marksOn(site)).toEqual({ "1-2": { "КР-1": 7.25 } });
  });

  it("typed before the student introduced themselves stay", async () => {
    localStorage.clear();
    const site = await visit();
    site.fillCalculator("algebra", FILLED);
    site.saveStudent(PRIMEROV);
    expect(marksOn(await visit())).toEqual({ "1-2": { "КР-1": 7.25 } });
  });

  it("are not written for a student the storage refused", async () => {
    const { fillCalculator, saveStudent } = await visit();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    saveStudent({ ...PRIMEROV, name: "Другой Олег" });
    setItem.mockRestore();
    fillCalculator("algebra", FILLED);
    expect(localStorage.getItem(STUDENT)).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("stay on the page when the storage has no room for a change", async () => {
    const site = await visit();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { result } = renderHook(() => site.useKeptMarks("algebra"));
    act(() => {
      result.current[1]("1-2", "КР-1", 8);
    });
    act(() => {
      result.current[1]("1-2", "КР-2", 9);
    });
    expect(result.current[0]).toEqual({ "1-2": { "КР-1": 8, "КР-2": 9 } });
    setItem.mockRestore();
    act(() => {
      result.current[1]("1-2", "КР-2", 10);
    });
    expect(marksOn(await visit())).toEqual({ "1-2": { "КР-1": 8, "КР-2": 10 } });
  });
});
