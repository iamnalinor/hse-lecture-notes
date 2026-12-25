import { expect, it } from "vitest";

import { offlineDocs } from "#web/domain/offline-docs.ts";

it("groups the files of the site data into documents named by their pages", () => {
  const lecture = "data/algebra/04_sep23_determinant_properties";
  expect(
    offlineDocs([
      "assets/index.js",
      "data/courses.json",
      `${lecture}/fragment.html`,
      `${lecture}/meta.json`,
      "data/algebra/kr1/meta.json",
      "data/algebra/theory/meta.json",
      "data/extra/intro-se/01_seminar/meta.json",
      "data/legal/popatkus/meta.json",
      "data/pud/algebra.json",
      "data/pud/index.json",
      "data/pud/photos/1.jpg",
    ]),
  ).toStrictEqual([
    {
      files: [`${lecture}/fragment.html`, `${lecture}/meta.json`],
      id: "algebra/04_sep23_determinant_properties",
      kind: "notes",
    },
    { files: ["data/algebra/kr1/meta.json"], id: "algebra/kr1", kind: "prep" },
    { files: ["data/algebra/theory/meta.json"], id: "algebra/theory", kind: "theory" },
    {
      files: ["data/extra/intro-se/01_seminar/meta.json"],
      id: "extra/intro-se/01_seminar",
      kind: "notes",
    },
    { files: ["data/legal/popatkus/meta.json"], id: "legal/popatkus", kind: "legal" },
    { files: ["data/pud/algebra.json"], id: "programs/algebra", kind: "program" },
  ]);
});
