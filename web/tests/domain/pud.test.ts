import { describe, expect, it } from "vitest";

import {
  currentStage,
  formatWeight,
  groupPudIndex,
  modulesLabel,
  PudIndexSchema,
  PudPageSchema,
} from "#web/domain/pud.ts";

const entry = (id: string, modules: [number, number], extra: Record<string, unknown> = {}) => ({
  credits: 3,
  hasGrading: true,
  id,
  modules,
  status: "обязательный",
  title: id,
  ...extra,
});

describe("pud", () => {
  it("writes weights as percents with a decimal comma", () => {
    expect(formatWeight(0.27)).toBe("27\u{A0}%");
    expect(formatWeight(0.105)).toBe("10,5\u{A0}%");
    expect(formatWeight(0.06)).toBe("6\u{A0}%");
    expect(formatWeight(1 / 3)).toBe("33,3\u{A0}%");
  });

  it("names a span of modules", () => {
    expect(modulesLabel([1, 2])).toBe("Модули 1–2");
    expect(modulesLabel([3, 3])).toBe("Модуль 3");
  });

  it("groups courses by the module they start in, seminars folded, courses without credits last", () => {
    const index = PudIndexSchema.parse([
      entry("algebra", [1, 4], { credits: 8 }),
      entry("nis-web", [1, 3], { group: "nis", status: "по выбору" }),
      entry("nis-ios", [1, 3], { group: "nis", status: "по выбору" }),
      entry("pe", [1, 4], { credits: 0 }),
      entry("cpp", [3, 4]),
    ]);
    const groups = groupPudIndex(index);
    expect(groups.map((g) => g.title)).toEqual(["Модуль 1", "Модуль 3", "Без кредитов"]);
    expect(groups[0]?.rows.map((r) => (r.kind === "course" ? r.entry.id : r.kind))).toEqual([
      "algebra",
      "nis",
    ]);
    const nis = groups[0]?.rows[1];
    expect(nis?.kind === "nis" ? nis.entries.map((e) => e.id) : []).toEqual(["nis-web", "nis-ios"]);
    expect(groups[2]?.rows.map((r) => (r.kind === "course" ? r.entry.id : r.kind))).toEqual(["pe"]);
  });

  it("opens the grading of the modules going on", () => {
    const stages = [
      { elements: [], modules: [1, 2] as [number, number], notes: [] },
      { elements: [], modules: [3, 4] as [number, number], notes: [] },
    ];
    expect(currentStage(stages, "2026-12-21")).toBe(0);
    expect(currentStage(stages, "2027-01-15")).toBe(1);
    expect(currentStage(stages, "2027-08-01")).toBe(1);
    expect(currentStage(stages.slice(0, 1), "2027-05-01")).toBe(0);
  });

  it("reads a page with split weights", () => {
    const page = PudPageSchema.parse({
      card: "https://www.hse.ru/ba/se/courses/1.html",
      credits: 8,
      grading: [
        {
          elements: [
            {
              name: "ИДЗ",
              parts: [
                { name: "ИДЗ-1", weight: 0.06 },
                { name: "ИДЗ-2", weight: 0.06, date: "2026-12-25" },
              ],
              weight: 0.12,
            },
          ],
          modules: [1, 2],
        },
      ],
      id: "algebra",
      modules: [1, 4],
      status: "обязательный",
      teachers: [{ name: "Михайлец Екатерина Викторовна" }],
      title: "Алгебра",
    });
    expect(page.grading[0]?.elements[0]?.parts[1]?.date).toBe("2026-12-25");
    expect(page.rules).toEqual([]);
  });
});
