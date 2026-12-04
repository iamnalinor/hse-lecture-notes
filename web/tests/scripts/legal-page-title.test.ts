import { expect, it } from "vitest";

import { legalPages } from "../../scripts/site-pages.ts";

it("uses the reader heading in legal page metadata", () => {
  const title =
    "Положение студентов Национального исследовательского университета «Высшая школа экономики»";
  const [, page] = legalPages(
    {
      lectures: {},
      legal: {
        documents: [
          {
            aliases: [],
            externalAppendices: [],
            group: "study",
            officialTitle: title,
            scopeNote: "",
            shortTitle: "ПОПАТКУС",
            slug: "popatkus",
            status: "active",
            summary: "",
            url: "https://www.hse.ru/docs/1",
          },
        ],
        groups: [],
      },
      preps: {},
      programs: [],
    },
    new Map(),
  );

  expect(page).toMatchObject({
    cover: { title: "ПОПАТКУС" },
    description: "ПОПАТКУС: Положение студентов НИУ ВШЭ",
    name: "Положение студентов НИУ ВШЭ",
  });
});
