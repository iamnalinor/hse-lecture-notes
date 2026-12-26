import type { ServiceCallOrder } from "../types";

/*
The wording of the system prompt and of the metadata tools that depends on when the provider wants
the service calls of a turn. `beside-answer` is what OpenAI caches: changing its text drops the
cached prefix.
*/

type Wording = {
  /** Sentences of the metadata prompt. */
  topicPrompt: string;
  suggestionPrompt: string;
  /** Parts of the tool descriptions. */
  topicTool: string;
  suggestionTool: string;
};

export const CALL_ORDER_WORDING: Readonly<Record<ServiceCallOrder, Wording>> = {
  "beside-answer": {
    topicPrompt:
      "Вызови скрытый set_topic с короткой темой в первом же ответе, вместе с другими вызовами (например, с поиском) или рядом с текстом ответа. Отдельный шаг ради темы не нужен, ждать результата тоже.",
    suggestionPrompt:
      "Вызови suggest_reply один раз в любом раунде: вместе с поиском, если уже понятно, к чему придет ответ, или вместе с финальным текстом.",
    topicTool: "вместе с другими вызовами или с текстом ответа",
    suggestionTool: "в любом раунде",
  },
  // Claude may return text written before a tool call as hidden thinking.
  "before-answer": {
    topicPrompt:
      "Вызови скрытый set_topic с короткой темой в первом же ответе, до его текста: вместе с другими вызовами (например, с поиском) или отдельно.",
    suggestionPrompt:
      "Вызови suggest_reply один раз до текста ответа: вместе с поиском, если уже понятно, к чему придет ответ, или отдельно. Не совмещай служебные вызовы с текстом ответа: сначала вызов, а после его результата — весь ответ целиком. Ничего из того, что должен увидеть студент, не пиши перед вызовом инструмента.",
    topicTool: "вместе с другими вызовами или перед текстом ответа",
    suggestionTool: "до текста ответа",
  },
};
