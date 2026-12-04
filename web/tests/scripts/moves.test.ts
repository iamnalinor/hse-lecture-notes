import { describe, expect, it } from "vitest";

import type { SitePage } from "../../src/domain/seo.ts";

import { parseRenames, redirectMoves } from "../../scripts/moves.ts";
import { movedRoutes, routeOfSource } from "../../scripts/site-pages.ts";

const page = (route: string, source: string): SitePage => ({
  crumbs: [],
  description: "Страница",
  image: "site",
  name: route,
  pdf: undefined,
  route,
  source,
});

describe("moved routes", () => {
  it("derives a page route from the path of its Markdown source", () => {
    expect(routeOfSource("notes/algebra/01_sep03_matrices.md")).toBe("algebra/01_sep03_matrices");
    expect(routeOfSource("prep/calculus/kr1.md")).toBe("calculus/kr1");
    expect(routeOfSource("theory/algebra.md")).toBe("algebra/theory");
    expect(routeOfSource("program/algebra.md")).toBe("algebra/program");
    expect(routeOfSource("legal/popatkus.md")).toBe("legal/popatkus");
  });

  it("lead every old address to the current one through chains, and leave reused or dead names alone", () => {
    // The newest rename comes first, as in `git log`.
    const hops = parseRenames(
      [
        "R090\tprep/calculus/quiz-limits.md\tprep/calculus/quiz_limits.md",
        "R088\tnotes/discrete/12_nov27_sets.md\tnotes/discrete/13_dec04_sets.md",
        "R085\tnotes/discrete/09_nov06_sets.md\tnotes/discrete/12_nov27_sets.md",
        "R084\tnotes/gone/01_a.md\tnotes/gone/01_b.md",
        "R083\tnotes/back/02_old.md\tnotes/back/02_moved.md",
        "R080\tnotes/loop/03_a.md\tnotes/loop/03_b.md",
        "R079\tnotes/loop/03_b.md\tnotes/loop/03_a.md",
        "",
      ].join("\n"),
    );
    const current = new Map([
      ["notes/discrete/13_dec04_sets.md", "discrete/13_dec04_sets"],
      ["prep/calculus/quiz_limits.md", "calculus/quiz_limits"],
      ["notes/back/02_old.md", "back/02_old"],
    ]);

    expect(movedRoutes(hops, current)).toEqual([
      ["calculus/quiz-limits", "calculus/quiz_limits"],
      ["discrete/09_nov06_sets", "discrete/13_dec04_sets"],
      ["discrete/12_nov27_sets", "discrete/13_dec04_sets"],
    ]);
  });

  it("stay with one file when its old name was taken up by another one", () => {
    // 01_a moved to 02_b; later a different file moved from 03_c to the vacated name 01_a.
    const hops = parseRenames(
      ["R100\tnotes/d/03_c.md\tnotes/d/01_a.md", "R090\tnotes/d/01_a.md\tnotes/d/02_b.md"].join(
        "\n",
      ),
    );
    const current = new Map([
      ["notes/d/01_a.md", "d/01_a"],
      ["notes/d/02_b.md", "d/02_b"],
    ]);

    expect(movedRoutes(hops, current)).toEqual([["d/03_c", "d/01_a"]]);
  });

  it("follow the newest rename when one old name was renamed twice", () => {
    const hops = parseRenames(
      ["R090\tnotes/d/old.md\tnotes/d/second.md", "R100\tnotes/d/old.md\tnotes/d/first.md"].join(
        "\n",
      ),
    );
    const current = new Map([
      ["notes/d/second.md", "d/second"],
      ["notes/d/first.md", "d/first"],
    ]);

    expect(movedRoutes(hops, current)).toEqual([["d/old", "d/second"]]);
  });

  it("follow a rename after a file briefly returned to a former name", () => {
    const hops = parseRenames(
      [
        "R100\tnotes/d/b.md\tnotes/d/current.md",
        "R100\tnotes/d/a.md\tnotes/d/b.md",
        "R100\tnotes/d/b.md\tnotes/d/a.md",
        "R100\tnotes/d/original.md\tnotes/d/b.md",
      ].join("\n"),
    );
    const current = new Map([["notes/d/current.md", "d/current"]]);

    expect(movedRoutes(hops, current)).toContainEqual(["d/original", "d/current"]);
  });
});

describe("redirect pages", () => {
  it("add the renames of the git log to the hand-written moves without doubles", () => {
    const log = [
      "R100\tnotes/algebra/03_sep16_permutations.md\tnotes/algebra/03_sep16_permutations_determinant.md",
      "R094\tprep/calculus/quiz-limits.md\tprep/calculus/quiz_limits.md",
      "M100\tnotes/algebra/01_sep03_matrices.md",
      "",
    ].join("\n");
    const pages = [
      page("calculus/quiz_limits", "prep/calculus/quiz_limits.md"),
      page(
        "algebra/03_sep16_permutations_determinant",
        "notes/algebra/03_sep16_permutations_determinant.md",
      ),
    ];

    const moves = redirectMoves(parseRenames(log), pages);

    // The hand-written quiz move keeps its anchor replacement; the one from git is a double.
    expect(moves.filter(({ from }) => from.startsWith("calculus/quiz"))).toEqual([
      {
        from: "calculus/quiz-o-symbols",
        hashReplace: ["quiz-o-symbols", "quiz_o_symbols"],
        to: "calculus/quiz_o_symbols",
      },
      {
        from: "calculus/quiz-limits",
        hashReplace: ["quiz-limits", "quiz_limits"],
        to: "calculus/quiz_limits",
      },
    ]);
    expect(moves).toContainEqual({
      from: "algebra/03_sep16_permutations",
      to: "algebra/03_sep16_permutations_determinant",
    });
    expect(moves.map(({ from }) => from)).toContain("algebra/glossary");
    // A route leads to one page only.
    expect(new Set(moves.map(({ from }) => from)).size).toBe(moves.length);
  });

  it("leave the route to the live page when a hand-written move claims it too", () => {
    expect(
      redirectMoves([], [page("algebra/registry", "prep/algebra/registry.md")]).map(
        ({ from }) => from,
      ),
    ).not.toContain("algebra/registry");
  });

  it("refuse a route of an unexpected form instead of writing outside the page folders", () => {
    const log = "R100\tnotes/algebra/%2e%2e.md\tnotes/algebra/01_x.md";

    expect(() =>
      redirectMoves(parseRenames(log), [page("algebra/01_x", "notes/algebra/01_x.md")]),
    ).toThrow(/unexpected form/u);
  });
});
