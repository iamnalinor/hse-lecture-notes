import { describe, expect, it } from "vitest";

import {
  FALLBACK_CHAT_SUGGESTIONS,
  getChatSuggestionPool,
  getChatSuggestions,
  pickRandomSuggestions,
  SUGGESTIONS_SHOWN,
} from "#web/domain/chat/suggestion-pools.ts";

describe("getChatSuggestionPool", () => {
  it("returns the page's own questions for home, a course and a known page", () => {
    for (const page of [
      { course: "", docId: "" },
      { course: "algebra", docId: "" },
      { course: "algebra", docId: "01_sep03_matrices" },
    ]) {
      expect(getChatSuggestionPool(page).length).toBeGreaterThanOrEqual(3);
      expect(getChatSuggestionPool(page)).not.toBe(FALLBACK_CHAT_SUGGESTIONS);
    }
  });

  it("asks the questions of the course or section on a page without its own", () => {
    for (const course of ["calculus", "programs"]) {
      expect(getChatSuggestionPool({ course, docId: "no-such-page" })).toBe(
        getChatSuggestionPool({ course, docId: "" }),
      );
      expect(getChatSuggestionPool({ course, docId: "" })).not.toBe(FALLBACK_CHAT_SUGGESTIONS);
    }
  });

  it("returns the fixed fallback where neither the page nor its course has questions", () => {
    const pool = getChatSuggestionPool({ course: "vvpi", docId: "04_dec16_seminar" });
    expect(pool).toBe(FALLBACK_CHAT_SUGGESTIONS);
    expect(pool).toHaveLength(SUGGESTIONS_SHOWN);
  });
});

describe("getChatSuggestions", () => {
  it("shows three distinct questions from the pool", () => {
    const docContext = { course: "algebra", docId: "kr1" };
    const pool = getChatSuggestionPool(docContext);
    const shown = getChatSuggestions(docContext);
    expect(shown).toHaveLength(SUGGESTIONS_SHOWN);
    expect(new Set(shown).size).toBe(SUGGESTIONS_SHOWN);
    for (const question of shown) {
      expect(pool).toContain(question);
    }
  });

  it("does not shuffle the fallback", () => {
    expect(getChatSuggestions({ course: "vvpi", docId: "" })).toEqual(FALLBACK_CHAT_SUGGESTIONS);
  });
});

describe("pickRandomSuggestions", () => {
  it("is deterministic for a given random source", () => {
    const pool = ["a", "b", "c", "d", "e", "f"];
    expect(pickRandomSuggestions(pool, 3, () => 0.5)).toEqual(
      pickRandomSuggestions(pool, 3, () => 0.5),
    );
  });
});
