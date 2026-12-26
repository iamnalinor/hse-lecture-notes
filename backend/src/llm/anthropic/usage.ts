import type { RoundTokenUsage } from "../../types";

type Raw = Record<string, unknown>;

const FIELDS = [
  "input_tokens",
  "cache_read_input_tokens",
  "cache_creation_input_tokens",
  "output_tokens",
] as const;

/**
Maps the usage of `message_start` overlaid with the cumulative one of `message_delta`. Here
`input_tokens` excludes cached tokens, while the accounting counts them inside the input.
*/
export function toRoundUsage(usage: Raw): null | RoundTokenUsage {
  const values = FIELDS.map((field) => usage[field] ?? (field.startsWith("cache_") ? 0 : null));
  if (values.some((n) => !(typeof n === "number" && Number.isSafeInteger(n) && n >= 0))) {
    return null;
  }
  const [uncached, cachedTokens, cacheWriteTokens, outputTokens] = values as [
    number,
    number,
    number,
    number,
  ];
  return {
    inputTokens: uncached + cachedTokens + cacheWriteTokens,
    cachedTokens,
    cacheWriteTokens,
    outputTokens,
  };
}
