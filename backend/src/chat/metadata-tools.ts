import type { LlmTool, ServiceCallOrder } from "../types";

import { defined } from "../defined";
import { codePoints, isNonEmpty } from "../text";
import { CALL_ORDER_WORDING } from "./call-order";
import { shortenThreadTitle } from "./thread-title";

export const MAX_METADATA_ARGUMENTS_CHARS = 4096;
export const MAX_SUGGESTION_CHARS = 80;
export const METADATA_TOOL_NAMES = new Set(["set_topic", "suggest_reply"]);
export function buildMetadataTools(order: ServiceCallOrder = "beside-answer"): LlmTool[] {
  const wording = CALL_ORDER_WORDING[order];
  const tool = (name: string, field: string, description: string): LlmTool => ({
    type: "function",
    name,
    strict: true,
    description,
    parameters: {
      type: "object",
      properties: {
        [field]: { type: "string", maxLength: field === "title" ? 48 : MAX_SUGGESTION_CHARS },
      },
      required: [field],
      additionalProperties: false,
    },
  });
  return [
    tool(
      "set_topic",
      "title",
      `Установи короткую тему чата в первом ответе, ${wording.topicTool}. Далее вызывай только при существенной смене цели. Тема — 2–4 слова, обычно до 30 символов, как название раздела: «Ранг матрицы», «Признак Коши». Без разметки.`,
    ),
    tool(
      "suggest_reply",
      "suggestion",
      `Предскажи конкретную следующую реплику студента после этого ответа. Вызов обязателен в каждом ходе, ${wording.suggestionTool}; сохраняется последний вызов. Пиши в манере студента: регистр, длина, разговорность и язык как в его репликах. Одна строка до 80 символов, без разметки.`,
    ),
  ];
}
function parseString(raw: string, field: string): string {
  if (raw.length > MAX_METADATA_ARGUMENTS_CHARS) {
    throw new Error("metadata_too_large");
  }
  const v: unknown = JSON.parse(raw);
  if (
    v === null ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== 1 ||
    typeof (v as Record<string, unknown>)[field] !== "string"
  ) {
    throw new Error("metadata_invalid");
  }
  const rawValue = defined((v as Record<string, string>)[field]);
  const value = rawValue.trim();
  if (
    !isNonEmpty(value) ||
    /[\p{Cc}\p{Cf}]/u.test(rawValue.replaceAll(/[\u{200C}\u{200D}]/gu, ""))
  ) {
    throw new Error("metadata_invalid");
  }
  return value;
}
export function parseTopicArguments(raw: string): string {
  return shortenThreadTitle(parseString(raw, "title").replaceAll(/\s+/gu, " "));
}
export function parseSuggestionArguments(raw: string): string {
  const value = parseString(raw, "suggestion");
  if (
    codePoints(value).length > MAX_SUGGESTION_CHARS ||
    // eslint-disable-next-line sonarjs/super-linear-regex, sonarjs/regex-complexity -- the length check above bounds the input, and the patterns are one list
    /[`$]|\\(?:[a-zA-Z]+|[()[\]])|\[[^\]]+\]\([^)]*\)|(?:^|\s)(?:\*\*|__|\*\S[^*]*\*|_\S[^_]*_)|^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s)/u.test(
      value,
    )
  ) {
    throw new Error("suggestion_invalid");
  }
  return value;
}

/**
The suggestion is the student's next line, so it starts the way the student starts: a student who
writes «х и у это что?» gets «а как найти аргумент?», not «А как…». Only the first letter
changes, and only when the student's message starts with a letter; an abbreviation («НОД») stays.
*/
export function matchStudentCase(suggestion: string, question: string): string {
  const [studentFirst = ""] = codePoints(question.trimStart());
  const [first = "", second = ""] = codePoints(suggestion);
  const isLowercaseStudent =
    studentFirst !== studentFirst.toUpperCase() && studentFirst === studentFirst.toLowerCase();
  const isAbbreviation =
    second !== "" && second === second.toUpperCase() && second !== second.toLowerCase();
  return isLowercaseStudent && !isAbbreviation
    ? first.toLowerCase() + suggestion.slice(first.length)
    : suggestion;
}
