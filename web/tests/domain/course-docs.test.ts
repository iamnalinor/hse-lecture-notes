import { expect, it } from "vitest";

import { courseDocTitle, isCourseDoc } from "#web/domain/course-docs.ts";

it.each([
  ["theory", true],
  ["program", false],
  ["kr1", false],
  ["04_sep23_determinant_properties", false],
])("%s is a course document: %s", (doc, expected) => {
  expect(isCourseDoc(doc)).toBe(expected);
});

it("titles the page and its shell like the smoke test of Pages expects", () => {
  expect(courseDocTitle("Алгебра", "theory")).toBe("Алгебра: теория");
});
