import { expect, it } from "vitest";

import { legalPages } from "../../scripts/site-pages.ts";
import { CatalogSchema } from "../../src/domain/schemas.ts";

const title = "Положение студентов НИУ ВШЭ";
const officialTitle =
  "Положение студентов Национального исследовательского университета «Высшая школа экономики»";

it.each([{ title, official_title: officialTitle }, { official_title: officialTitle }])(
  "uses the shortened legal title in page metadata for %j",
  (titles) => {
    const catalog = CatalogSchema.parse({
      lectures: {},
      legal: {
        documents: [
          {
            ...titles,
            group: "study",
            short_title: "ПОПАТКУС",
            slug: "popatkus",
            url: "https://www.hse.ru/docs/1",
          },
        ],
      },
    });
    const [, page] = legalPages(catalog, new Map());

    expect(page).toMatchObject({
      cover: { title: "ПОПАТКУС" },
      description: `ПОПАТКУС: ${title}`,
      name: title,
    });
  },
);
