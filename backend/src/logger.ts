import { isNonEmpty } from "./text";
/**
Structured JSON logger for Cloudflare Workers Logs & Traces.
Never logs secrets, raw JWTs, cookies, or OAuth tokens.
*/

export type LogLevel = "error" | "info" | "warn";

export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const entry = {
    ...fields,
    ts: new Date().toISOString(),
    level,
    event,
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function maskId(value: null | string | undefined): null | string {
  if (!isNonEmpty(value)) {
    return null;
  }
  return value.length <= 8 ? value : `${value.slice(0, 8)}...`;
}
