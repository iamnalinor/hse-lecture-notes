import { expect, test } from "bun:test";

import {
  buildMetadataTools,
  matchStudentCase,
  parseSuggestionArguments,
  parseTopicArguments,
} from "../../src/chat/metadata-tools";

test("separate strict metadata tools each have one required string", () => {
  const tools = buildMetadataTools();
  expect(tools.map((t) => t.name)).toEqual(["set_topic", "suggest_reply"]);
  for (const t of tools) {
    expect(t.strict).toBe(true);
    expect(t.parameters.additionalProperties).toBe(false);
    expect(t.parameters.required).toHaveLength(1);
  }
  expect(parseTopicArguments('{"title":"Производные"}')).toBe("Производные");
  expect(() => parseTopicArguments('{"title":null}')).toThrow();
  expect(() => parseTopicArguments('{"title":""}')).toThrow();
  expect(parseSuggestionArguments('{"suggestion":"А как по алгебре?"}')).toBe("А как по алгебре?");
  for (const suggestion of ["x".repeat(81), "**Дальше**", "$x$", "два\nтри"]) {
    expect(() => parseSuggestionArguments(JSON.stringify({ suggestion }))).toThrow();
  }
});

test("a suggestion follows the case of the student's first letter", () => {
  expect(matchStudentCase("А как найти аргумент?", "х и у это что?")).toBe("а как найти аргумент?");
  expect(matchStudentCase("А как найти аргумент?", "Что такое x?")).toBe("А как найти аргумент?");
  // An abbreviation keeps its capitals.
  expect(matchStudentCase("НОД как считать?", "а дальше?")).toBe("НОД как считать?");
  // A question that starts with a formula or a digit says nothing about case.
  expect(matchStudentCase("Почему так?", "$x^2$ это что")).toBe("Почему так?");
  expect(matchStudentCase("Почему так?", "  что дальше")).toBe("почему так?");
});
