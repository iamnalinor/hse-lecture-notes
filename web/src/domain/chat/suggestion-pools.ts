import type { ChatDocContext } from "./model.ts";

/** Injected at build time from `content/chat-suggestions/*.yaml` by `scripts/chat-suggestions.ts`.
Keys are `@home`, `<course>`, or `<course>/<id>`. */
declare const CHAT_SUGGESTIONS: Readonly<Record<string, readonly string[]>>;

export const SUGGESTIONS_SHOWN = 3;

const SUGGESTIONS_MAP: Readonly<Record<string, readonly string[]>> = CHAT_SUGGESTIONS;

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

/** A page without questions of its own asks those of its course or section. */
export const getChatSuggestionPool = (docContext: ChatDocContext): readonly string[] =>
  SUGGESTIONS_MAP[keyOf(docContext)] ??
  SUGGESTIONS_MAP[docContext.course] ??
  FALLBACK_CHAT_SUGGESTIONS;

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
