import { describe, expect, it } from "vitest";

import { ROUNDING_CLAUSE } from "#web/domain/legal.ts";

const SOURCES = import.meta.glob<string>("../../../content/legal/*.md", {
  eager: true,
  import: "default",
  query: "?raw",
});

describe("legal", () => {
  it("links the programs to a clause about rounding that exists", () => {
    const source = SOURCES[`../../../content/legal/${ROUNDING_CLAUSE.slug}.md`];
    const clause = source
      ?.split(`::: {.clause #${ROUNDING_CLAUSE.anchor} `)[1]
      ?.split(/^:{3,}\s*$/mu, 1)[0];
    expect(clause).toMatch(/арифметическое округление/u);
  });
});
