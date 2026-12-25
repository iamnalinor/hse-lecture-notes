import { expect, test } from "bun:test";

import type { Problems } from "../../src/aiya/source";

import { readHomework, type SolvedEvent } from "../../src/grades/homework";

const NAME = "примеров а. б.";
const at = (time: string) => Date.parse(`${time}+03:00`);

function homework(contests: Record<string, Problems>, events: Partial<SolvedEvent>[] = []) {
  const [student] = readHomework(
    {
      261: {
        etag: null,
        retrieved_at: 1,
        contests: Object.fromEntries(
          Object.entries(contests).map(([id, problems]) => [id, { [NAME]: problems }]),
        ),
      },
    },
    events.map((event) => ({
      contest_id: 2402,
      group_id: 261,
      old_status: null,
      problem_id: 1,
      retrieved_at: 0,
      student_name: NAME,
      ...event,
    })),
    at("2026-12-25T12:00:00"),
  );
  return student?.marks.ДЗ;
}

test("solved before the first snapshot: on time when the due date was ahead, otherwise a range", () => {
  const mark = homework({
    2401: { 1: "OK", 2: "RJ", 3: "DQ", 4: null },
    2402: { 1: "AC" },
  });
  expect(mark?.parts?.slice(0, 3)).toEqual([
    { high: 2, low: 1.5, max: 7, name: "ДЗ-1" },
    { high: 1, low: 1, max: 7, name: "ДЗ-2" },
    { name: "ДЗ-3" },
  ]);
  expect(mark).toMatchObject({ high: 0.71, low: 0.6, open: true });
});

const points = (time: string, old_status: null | string = null) => {
  const part = homework({ 2402: { 1: "AC" } }, [{ old_status, retrieved_at: at(time) }])
    ?.parts?.[1];
  return part !== undefined && "low" in part ? [part.low, part.high] : null;
};

test("a seen solution is worth 1, 0.75 or 0.5 by its time, a range within the polling delay", () => {
  expect(points("2026-12-18T10:00:00")).toEqual([1, 1]);
  expect(points("2026-12-19T10:05:00")).toEqual([0.75, 1]);
  expect(points("2026-12-20T10:00:00")).toEqual([0.75, 0.75]);
  expect(points("2026-12-27T10:00:00")).toEqual([0.5, 0.5]);
  // Accepted, later reviewed: the event is about the review, the solution was there before.
  expect(points("2026-12-27T10:00:00", "AC")).toEqual([1, 1]);
});
