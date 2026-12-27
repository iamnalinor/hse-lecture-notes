import { expect, test } from "bun:test";

import { parseCsv } from "../../src/grades/csv";
import { LAYOUTS } from "../../src/grades/layouts";
import { readSheet, SheetLayoutError } from "../../src/grades/sheet";
import { isFullName, nameKey, normalizeGroup, withInitials } from "../../src/grades/student";

test("CSV cells keep commas, quotes and line breaks inside quotes", () => {
  expect(parseCsv('a,"b, ""c""\r\nd",\r\n,,1\r\n')).toEqual([
    ["a", 'b, "c"\nd', ""],
    ["", "", "1"],
  ]);
  expect(parseCsv("a,b")).toEqual([["a", "b"]]);
  expect(parseCsv("a\n\nb")).toEqual([["a"], [""], ["b"]]);
});

test("names and groups get one spelling", () => {
  expect(nameKey("  Примерова-Тестова  Алёна (ст.) ")).toBe("примерова-тестова алена");
  expect(nameKey("Примерова – Тестова Алена")).toBe("примерова-тестова алена");
  expect(nameKey("Примеров Афанасий -")).toBe("примеров афанасий");
  expect(
    ["примеров афанасий", "примеров", "- -", "примеров -"].map((key) => isFullName(key)),
  ).toEqual([true, false, false, false]);
  expect(withInitials("примеров афанасий борисович")).toBe("примеров а. б.");
  expect(["БПИ261", "261.0", "2610", " 269 "].map((group) => normalizeGroup(group))).toEqual([
    "261",
    "261",
    "2610",
    "269",
  ]);
  expect(["260", "2611", "Прочие"].map((group) => normalizeGroup(group))).toEqual([
    null,
    null,
    null,
  ]);
});

const calculus = (rows: string) =>
  readSheet(
    parseCsv(
      `ФИО,ДЗ-1,ДЗ-2,"ДЗ ",Квиз 1,Квизы,КР 2,КР 1,Коллок,Доп. лист 1,Доп. листы,Бонус,Оценка\n${rows}`,
    ),
    LAYOUTS.calculus_group,
    "263",
  );

test("columns are found by headings, a decimal comma is read and an empty cell is not a zero", () => {
  const [first, second] = calculus(
    'Примеров Афанасий Борисович,"7,5",,"3,75",0,0,,5,6,,0,0,4\nТестова Вера,10,,5,9,9,,н/я,#N/A,,0,0,\n,1,,,,,,,,,,,',
  );
  expect(first).toEqual({
    group: "263",
    name: "примеров афанасий борисович",
    marks: {
      ДЗ: {
        high: 3.75,
        low: 3.75,
        parts: [{ high: 7.5, low: 7.5, max: 10, name: "ДЗ-1" }, { name: "ДЗ-2" }],
      },
      Quiz: { high: 0, low: 0, parts: [{ high: 0, low: 0, max: 10, name: "Quiz 1" }] },
      "КР-1": { high: 5, low: 5 },
      Коллоквиум: { high: 6, low: 6 },
    },
  });
  // Nobody has КР-2, extra sheets or activity yet: their zeros are formulas over empty cells.
  expect(Object.keys(second?.marks ?? {})).toEqual(["ДЗ", "Quiz"]);
});

test("two rows of headings: the lower one names the columns and the first repeat wins", () => {
  const students = readSheet(
    parseCsv(
      `,ФИО,Семинары,,,ИДЗ,,КР,Экзамен,,Неявки
,,Семинары 1 модуль,Семинары 2 модуль,Семинары итог,ИДЗ 1,ИДЗ 2,КР 1,Экзамен,Балл (округл),КР 1
1,Примеров Афанасий,8,,4,9,,7,0,3,1`,
    ),
    LAYOUTS.algebra_totals,
    "261",
  );
  expect(students[0]?.marks).toEqual({
    "КР-1": { high: 7, low: 7 },
    ИДЗ: { parts: [{ high: 9, low: 9, max: 10, name: "ИДЗ-1" }, { name: "ИДЗ-2" }] },
    // What is inside comes from sheets of its own.
    Семинары: { high: 4, low: 4 },
  });
});

const DISCRETE = 'Группа,Студент,КР1,КР2,ДЗ2,"Студент\nСДАЕТ экзамен",ИК2';

test("the exam has a mark, even a zero, only for those the sheet says take it", () => {
  const students = readSheet(
    parseCsv(
      `${DISCRETE}\n261,Примеров Афанасий,5,6,7,1,0\n,Тестова Вера,5,6,7,0,0\n,Другой Олег,5,6,7,1,`,
    ),
    LAYOUTS.discrete_totals,
    null,
  );
  expect(students.map(({ marks }) => marks?.["Экзамен"])).toEqual([
    { high: 0, low: 0 },
    undefined,
    undefined,
  ]);
});

test("marks keep their digits, and a number out of the scale is not a mark", () => {
  const [student] = calculus("Примеров Афанасий,,,6.49999996,,75,-1,,,,,,");
  expect(student?.marks).toEqual({
    ДЗ: { high: 6.49999996, low: 6.49999996, parts: [{ name: "ДЗ-1" }, { name: "ДЗ-2" }] },
  });
});

test("a slip of the pen does not turn the zeros of a formula into marks", () => {
  const [first] = calculus("Примеров Афанасий,,,,,,0,,,,,,\nТестова Вера,,,,,,75,,,,,,");
  expect(first?.marks).toEqual({});
});

test("the group stands only in the first row of its students", () => {
  const students = readSheet(
    parseCsv(
      `${DISCRETE}\n261,Примеров Афанасий,5,6,7,0,\n,Тестова Вера,5,6,7,0,\nПрочие,Другой Олег,5,6,7,0,`,
    ),
    LAYOUTS.discrete_totals,
    null,
  );
  expect(students.map(({ group }) => group)).toEqual(["261", "261", null]);
});

const read = (text: string) => () => readSheet(parseCsv(text), LAYOUTS.intro_se_group, "261");

test("a sheet that names no group anywhere is an error", () => {
  const rows = parseCsv("ФИО,ДЗ 1 (оценка),ДЗ 2 (оценка),Экзамен\nПримеров Афанасий,9,,");
  expect(() => readSheet(rows, LAYOUTS.intro_se_group, null)).toThrow("no column with groups");
});

test("a missing column or an empty sheet is an error, not empty marks", () => {
  const headings = "ФИО,ДЗ 1 (тема),ДЗ 1 (оценка),ДЗ 2 (оценка),Экзамен";
  expect(read("Имя,Оценка\nа,1")).toThrow(SheetLayoutError);
  expect(read("ФИО,ДЗ 1 (оценка),Экзамен\nПримеров Афанасий,1,1")).toThrow("no column for ДЗ-2");
  // A renamed total: the works alone would leave the element out of the grade.
  expect(() =>
    readSheet(parseCsv("ФИО,ДЗ-1,ДЗ итог\nПримеров Афанасий,9,9"), LAYOUTS.calculus_group, "261"),
  ).toThrow("no column for ДЗ");
  expect(read(headings)).toThrow("no students");
  expect(read(`${headings}\nПримеров Афанасий,тема,9,,`)()).toHaveLength(1);
});
