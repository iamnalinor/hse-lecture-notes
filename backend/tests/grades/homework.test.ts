import { expect, test } from "bun:test";

import type { Problems } from "../../src/aiya/source";

import { readHomework, type SolvedEvent } from "../../src/grades/homework";

const NAME = "примеров а. б.";
const at = (time: string) => Date.parse(`${time}+03:00`);

const DEADLINES = {
  2401: at("2026-12-12T10:00:00"),
  2402: at("2026-12-19T10:00:00"),
  2403: at("2027-01-16T10:00:00"),
};
const [FIRST, SECOND, THIRD] = ["2026-12-12", "2026-12-19", "2027-01-16"].map(
  (day) => `${day}T10:00:00+03:00`,
);

function homework(contests: Record<string, Problems>, events: Partial<SolvedEvent>[] = []) {
  const [student] = readHomework(
    {
      261: {
        etag: null,
        retrieved_at: 1,
        deadlines: DEADLINES,
        contests: Object.fromEntries(
          Object.entries(contests).map(([id, problems]) => [id, { [NAME]: problems }]),
        ),
      },
    },
    events.map((event) => ({
      contest_id: 2402,
      group_id: 261,
      previous_at: null,
      problem_id: 1,
      retrieved_at: 0,
      student_name: NAME,
      ...event,
    })),
  );
  return student?.marks;
}

test("solved before the first snapshot: on time when the due date was ahead, otherwise a range", () => {
  const mark = homework({
    2401: { 1: "OK", 2: "RJ", 3: "DQ", 4: null },
    2402: { 1: "AC" },
    // Its due date is not known.
    2404: { 1: "AC" },
  })?.ДЗ;
  expect(mark?.parts?.slice(0, 4)).toEqual([
    {
      cases: [
        { mark: 2, when: "Если сдал до дедлайна" },
        // The first snapshot came six hours after the due date: no solution in it is a week late.
        { mark: 1.5, when: "Если сдал со штрафом 0.75x" },
      ],
      deadline: FIRST,
      high: 2,
      low: 1.5,
      max: 7,
      name: "ДЗ-1",
    },
    { deadline: SECOND, high: 1, low: 1, max: 7, name: "ДЗ-2" },
    { deadline: THIRD, name: "ДЗ-3" },
    {
      cases: [
        { mark: 1, when: "Если сдал до дедлайна" },
        { mark: 0.75, when: "Если сдал со штрафом 0.75x" },
        { mark: 0.5, when: "Если сдал со штрафом 0.5x" },
      ],
      high: 1,
      low: 0.5,
      max: 7,
      name: "ДЗ-4",
    },
  ]);
  expect(mark).toMatchObject({ high: 40 / 42, low: 30 / 42 });
  expect(mark?.cases?.map((item) => item.mark)).toEqual([40 / 42, 32.5 / 42, 30 / 42]);
});

const points = (time: string, previous: null | number = null) => {
  const event = { previous_at: previous, retrieved_at: at(time) };
  const part = homework({ 2402: { 1: "AC" } }, [event])?.ДЗ?.parts?.[1];
  return part?.low === undefined ? null : [part.low, part.high];
};

test("a seen solution is worth 1, 0.75 or 0.5 by its time, a range within the polling delay", () => {
  expect(points("2026-12-18T10:00:00")).toEqual([1, 1]);
  expect(points("2026-12-19T10:05:00")).toEqual([0.75, 1]);
  expect(points("2026-12-20T10:00:00")).toEqual([0.75, 0.75]);
  expect(points("2026-12-27T10:00:00")).toEqual([0.5, 0.5]);
});

test("a range names only the delays a solution could have had", () => {
  // The last page before it came after the due date.
  const event = { previous_at: at("2026-12-20T09:00:00"), retrieved_at: at("2026-12-26T12:00:00") };
  const part = homework({ 2402: { 1: "AC" } }, [event])?.ДЗ?.parts?.[1];
  expect(part).toEqual({
    cases: [
      { mark: 0.75, when: "Если сдал со штрафом 0.75x" },
      { mark: 0.5, when: "Если сдал со штрафом 0.5x" },
    ],
    deadline: SECOND,
    high: 0.75,
    low: 0.5,
    max: 7,
    name: "ДЗ-2",
  });
});

test("after failed polls a solution could have been sent since the last page there was", () => {
  expect(points("2026-12-20T10:00:00", at("2026-12-20T09:55:00"))).toEqual([0.75, 0.75]);
  expect(points("2026-12-20T10:00:00", at("2026-12-19T09:00:00"))).toEqual([0.75, 1]);
  // The student was in no page before.
  expect(points("2026-12-27T10:00:00", 0)).toEqual([0.5, 1]);
});

test("a page made at the deadline itself leaves no on-time solution", () => {
  expect(points("2026-12-20T10:00:00", at("2026-12-19T10:00:00"))).toEqual([0.75, 0.75]);
});

test("a dash or a dot for a missing patronymic is dropped, and the times are still found", () => {
  for (const name of ["примеров ё. -.", "примеров ё. .", "примеров ё."]) {
    const contests = { 2402: { [name]: { 1: "AC" as const } } };
    const [student] = readHomework(
      { 261: { contests, deadlines: DEADLINES, etag: null, retrieved_at: 1 } },
      [
        {
          contest_id: 2402,
          group_id: 261,
          previous_at: null,
          problem_id: 1,
          retrieved_at: at("2026-12-27T10:00:00"),
          student_name: name,
        },
      ],
    );
    expect(student?.name).toBe("примеров е.");
    expect(student?.marks?.ДЗ?.parts?.[1]).toMatchObject({ high: 0.5, low: 0.5 });
  }
});

test("a defended contest is guessed by its accepted problems, the rejected ones do not count", () => {
  const defense = homework({
    2401: { 1: "OK", 2: "OK", 3: "OK", 4: "OK", 5: "OK", 6: "RJ", 7: null },
    2402: { 1: "AC", 2: "AC", 3: "AC", 4: "AC", 5: "AC" },
  })?.["Защита ДЗ"];
  expect(defense).toMatchObject({
    guessed: true,
    high: (5 / 7 / 6) * 10,
    low: (5 / 7 / 6) * 10,
  });
  expect(defense?.parts?.slice(0, 2)).toEqual([
    { high: 5 / 7, low: 5 / 7, max: 1, name: "ДЗ-1" },
    { name: "ДЗ-2" },
  ]);
});

test("a few reviewed problems are not a defense", () => {
  const reviewed: Problems = { 1: "OK", 2: "OK", 3: "OK", 4: "RJ", 5: "AC" };
  expect(homework({ 2401: reviewed })?.["Защита ДЗ"]).not.toHaveProperty("guessed");
});

test("without defended contests there is no guess", () => {
  const defense = homework({ 2401: { 1: "AC" } })?.["Защита ДЗ"];
  expect(defense).not.toHaveProperty("low");
  expect(defense).not.toHaveProperty("guessed");
});
