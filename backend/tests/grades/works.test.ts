import { expect, test } from "bun:test";

import type { StoredPart } from "../../src/grades/work-parts";

import { BONUS } from "../../src/grades/algebra-homework";
import { parseCsv } from "../../src/grades/csv";
import { SheetLayoutError } from "../../src/grades/sheet";
import { NOBODY, readWorks, withWorks, WORK_SHEETS, type WorkKind } from "../../src/grades/works";

const TOTAL = { high: 8, low: 8 };
const DISCRETE = Object.keys(WORK_SHEETS).filter((kind) => kind.startsWith("discrete"));
type Sheet = { readonly kind: string; readonly element: string; readonly group?: string };
const partsOf = (csv: string, { element, group, kind }: Sheet) =>
  readWorks(parseCsv(csv), kind as WorkKind, group ?? null).map(
    ({ marks }) => marks?.[element]?.parts ?? [],
  );

const HOMEWORK = `Группа,ФИО,Действительная группа,1а,1б,2*,Защита: штраф,Балл,Балл*
261,Примеров Афанасий,261,1,"0,5",1,,"1,5",1
261,Тестова Вера,261,,,,,0,0`;

test("discrete: plain problems of all the works make 8 points of the element, the hard ones 2", () => {
  const read = DISCRETE.map((kind) => partsOf(HOMEWORK, { element: "ДЗ", kind }));
  const of = (student: number) => read.flatMap((students) => students[student] ?? []);
  const mark = withWorks("discrete", TOTAL, of(0).toReversed());
  expect(mark).toMatchObject(TOTAL);
  expect(mark?.parts?.map(({ name }) => name)).toEqual([
    "ДЗ-1А",
    "ДЗ-1Б",
    "ДЗ-1В",
    "ДЗ-2А",
    "ДЗ-2Б",
    "ДЗ-2В",
  ]);
  const [work] = mark?.parts ?? [];
  expect(work).toMatchObject({ high: 2.5, low: 2.5, max: 3 });
  // 12 plain problems and 6 hard ones in all.
  expect(work?.worth).toBeCloseTo((8 * 2) / 12 + 2 / 6);
  expect(work?.earned?.low).toBeCloseTo((8 * 1.5) / 12 + 2 / 6);
  // Nothing in the row but the sums of formulas: not a zero.
  expect(withWorks("discrete", TOTAL, of(1))?.parts?.[0]).not.toHaveProperty("low");
});

test("discrete: without one of the sheets the weights are unknown, so there are no works", () => {
  const parts = DISCRETE.slice(1).flatMap(
    (kind) => partsOf(HOMEWORK, { element: "ДЗ", kind })[0] ?? [],
  );
  expect(withWorks("discrete", TOTAL, parts)).toEqual(TOTAL);
});

const seminars = (numbers: readonly number[], rows: string) =>
  `ФИО,${",,,".repeat(numbers.length)}Итоги
${numbers.map((number) => `,ДЗ-${number},,`).join("")},Бонус за ДЗ
,${numbers.map(() => "Бонус за ДЗ,Число задач,Сдано позже").join(",")},
${rows}`;
const seminarsOf = (csv: string, module: number, student = 0): readonly StoredPart[] =>
  partsOf(csv, { element: "Семинары", group: "261", kind: `algebra_seminars_${module}` })[
    student
  ] ?? [];
const FIRST = seminars([1, 2], 'Примеров Афанасий,,6,,,,10,0\nТестова Вера,,10,,,10,,"0,4"');
const SECOND = seminars([9, 10], "Примеров Афанасий,,5,,,,,0\nТестова Вера,,10,,,,,0");
const settled = [...seminarsOf(SECOND, 2), ...seminarsOf(FIRST, 1)];
const same = (value: number) => ({ high: value, low: value });

test("algebra: a homework weighs by the best result of the group, late problems count 0.7", () => {
  const mark = withWorks("algebra", same(8), settled);
  expect(mark).toEqual({
    ...same(8),
    parts: [
      { earned: same(1.5), ...same(6), max: 10, name: "ДЗ-1", worth: 2.5 },
      { earned: same(1.75), ...same(7), max: 10, name: "ДЗ-2", worth: 2.5 },
      // Nobody has a mark for the tenth yet.
      { earned: same(2.5), ...same(5), max: 10, name: "ДЗ-9", worth: 5 },
      { earned: same(0), ...same(0), name: BONUS },
    ],
  });
  // A bonus does not lift a module over 10.
  expect(withWorks("algebra", same(5), seminarsOf(FIRST, 1, 1))?.parts?.at(-1)).toEqual({
    earned: same(0),
    ...same(0),
    name: BONUS,
  });
});

const form = (rows: string) =>
  `Отметка времени,"Фамилия, имя",№ 1,№ 2 а),№ 2 б)* ,Число задач,Число баллов,Файл\n${rows}`;
const sentTo = (csv: string, name: string) =>
  readWorks(parseCsv(csv), "algebra_homework_11", "261").find((student) => student.name === name)
    ?.marks?.["Семинары"]?.parts ?? [];

test("algebra: homework sent but not checked is a range, late problems count 0.7", () => {
  const csv = form(`25.11.2026 2:59:00,Примеров Афанасий,Решено,,Решено,2,0,
25.11.2026 03:00:01,Примеров Афанасий,Решено,Решено,,2,,
24.11.2026 10:00:00,Тестова Вера Игоревна,Решено,,,1,1,`);
  expect(sentTo(csv, "примеров афанасий")).toMatchObject([
    {
      cases: [
        { mark: 1.7, when: "Если все зачтут" },
        { mark: 0, when: "Если ничего не зачтут" },
      ],
      high: 1.7,
      low: 0,
      max: 2,
      name: "ДЗ-11",
    },
  ]);
  expect(sentTo(csv, "тестова вера")).toMatchObject([same(1)]);
  expect(sentTo(csv, NOBODY)[0]).not.toHaveProperty("low");
  const mark = withWorks("algebra", same(8), [...settled, ...sentTo(csv, "примеров афанасий")]);
  // 3.25 for the first module; 5 or 6.7 points out of 12 for the second.
  expect(mark).toMatchObject({
    cases: [
      { mark: 8, when: "Сейчас в ведомости" },
      { mark: 6, when: "Если непроверенные ДЗ зачтут" },
      { mark: 5, when: "Если не зачтут" },
    ],
    high: 6,
    low: 5,
  });
  expect(mark?.parts?.map(({ name }) => name)).toEqual(["ДЗ-1", "ДЗ-2", "ДЗ-9", "ДЗ-11", BONUS]);
});

const sentTwice = (first: string, second: string, solved = ["Решено,Решено,", "Решено,Решено,"]) =>
  sentTo(
    form(`20.11.2026 10:00:00,Примеров Афанасий,${solved[0]},2,${first},
21.11.2026 10:00:00,Примеров Афанасий,${solved[1]},2,${second},`),
    "примеров афанасий",
  );

test("algebra: homework in pieces adds up, sent again as a whole it does not", () => {
  expect(sentTwice("1", '"0,5"', ["Решено,,", ",Решено,"])).toMatchObject([same(1.5)]);
  expect(sentTwice('"0,5"', "1", ["Решено,,", "Решено,,"])).toMatchObject([same(1)]);
  // The extra problem is a bonus, and counts once too.
  expect(sentTwice('"1,5"', "1", ["Решено,,Решено", ",Решено,"])).toMatchObject([same(2.5)]);
  expect(sentTwice('"1,5"', "2", ["Решено,,Решено", ",Решено,Решено"])).toMatchObject([same(2.5)]);
  expect(sentTwice('"1,5"', "2")).toMatchObject([same(2)]);
});

test("algebra: a piece not checked yet makes a range over the points already given", () => {
  const csv = form(`24.11.2026 10:00:00,Примеров Афанасий,Решено,,,1,1,
25.11.2026 10:00:00,Примеров Афанасий,,Решено,,1,0,
24.11.2026 10:00:00,Тестова Вера,Решено,,,1,1,`);
  expect(sentTo(csv, "примеров афанасий")).toMatchObject([
    {
      cases: [
        { mark: 1.7, when: "Если все зачтут" },
        { mark: 1, when: "Если больше ничего не зачтут" },
      ],
      high: 1.7,
      low: 1,
      // What is late does not change the best result on time.
      max: 1,
    },
  ]);
  // The same problems sent again count once.
  expect(sentTwice("1", "0")).toMatchObject([{ high: 2, low: 1 }]);
});

test("algebra: homework nobody handed in on time does not count", () => {
  const csv = form("26.11.2026 10:00:00,Примеров Афанасий,Решено,,,1,1,");
  expect(sentTo(csv, "примеров афанасий")).toEqual([]);
  expect(sentTo(csv, NOBODY)).toEqual([]);
});

test("algebra: the teacher's sheet wins over the form, and new homework the student did not send counts", () => {
  const known = {
    name: "ДЗ-9",
    work: { best: 2, isNew: true, module: 2, points: same(2) },
  } as const;
  expect(withWorks("algebra", same(8), [...settled, known])).toEqual(
    withWorks("algebra", same(8), settled),
  );
  const missed = sentTo(form("24.11.2026 10:00:00,Тестова Вера,Решено,,,1,8,"), NOBODY);
  expect(withWorks("algebra", same(6), [...settled, ...missed])).toMatchObject({
    cases: [
      { mark: 6, when: "Сейчас в ведомости" },
      { mark: 5, when: "С новыми ДЗ" },
    ],
    ...same(5),
  });
});

test("a sheet with other columns is an error", () => {
  expect(() =>
    partsOf("ФИО,1а\nПримеров Афанасий,1", { element: "ДЗ", kind: "discrete_homework_1a" }),
  ).toThrow(SheetLayoutError);
  expect(() => sentTo('Отметка времени,"Фамилия, имя"\n1,Примеров Афанасий', NOBODY)).toThrow(
    "no problems",
  );
  expect(() => seminarsOf(seminars([1], ",,,,"), 1)).toThrow("no students");
});
