import { codePoints, isNonEmpty } from "../text";

export const MAX_THREAD_TITLE_LENGTH = 48;

export function shortenThreadTitle(text: string): string {
  const characters = codePoints(text);
  return characters.length > MAX_THREAD_TITLE_LENGTH
    ? `${characters
        .slice(0, MAX_THREAD_TITLE_LENGTH - 1)
        .join("")
        .trimEnd()}…`
    : text;
}

// The first question is a display fallback only. The indexed lookup adds no API round trip.
export const firstQuestionSql = `(SELECT substr(content_tex, 1, 240) FROM chat_messages
  WHERE thread_id = chat_threads.id AND role = 'user' ORDER BY seq LIMIT 1)`;

export function displayThreadTitle(generated: null | string, firstQuestion: null | string): string {
  const question = firstQuestion?.replaceAll(/\s+/g, " ").trim();
  return generated ?? shortenThreadTitle(isNonEmpty(question) ? question : "Новый чат");
}
