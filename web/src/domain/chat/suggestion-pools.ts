import type { ChatDocContext } from "./model.ts";

import chatSuggestionsData from "./suggestions.json";

export const SUGGESTIONS_SHOWN = 3;

/** Generated from `content/chat-suggestions/*.yaml` by `pipeline/build_chat_suggestions.py`.
Keys are `@home`, `<course>`, or `<course>/<id>`. */
const SUGGESTIONS_MAP: Readonly<Record<string, readonly string[]>> = chatSuggestionsData;

export const FALLBACK_CHAT_SUGGESTIONS: readonly string[] = [
  "Объясни ключевую идею простыми словами",
  "Какие здесь типичные ошибки и как их избежать?",
  "Проверь меня: задай несколько коротких вопросов по этому материалу",
];

const keyOf = ({ course, docId }: ChatDocContext): string => {
  if (course === "") {
    return "@home";
  }
  return docId === "" ? course : `${course}/${docId}`;
};

export const getChatSuggestionPool = (docContext: ChatDocContext): readonly string[] =>
  SUGGESTIONS_MAP[keyOf(docContext)] ?? FALLBACK_CHAT_SUGGESTIONS;

export const pickRandomSuggestions = (
  pool: readonly string[],
  count: number = SUGGESTIONS_SHOWN,
  random: () => number = Math.random,
): readonly string[] =>
  pool
    .map((prompt) => ({ key: random(), prompt }))
    .toSorted((a, b) => a.key - b.key)
    .slice(0, count)
    .map((item) => item.prompt);

export const getChatSuggestions = (docContext: ChatDocContext): readonly string[] => {
  const pool = getChatSuggestionPool(docContext);
  return pool === FALLBACK_CHAT_SUGGESTIONS ? pool : pickRandomSuggestions(pool);
};
