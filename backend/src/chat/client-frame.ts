import type { ClientChatCommand } from "../types";

import { isNonEmpty } from "../text";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseClientFrame(raw: string): ClientChatCommand {
  const frame: unknown = JSON.parse(raw);
  if (!isRecord(frame)) {
    throw new Error("Expected a JSON object for the chat command.");
  }
  if (frame.type === "stop") {
    return { type: "stop" };
  }
  if (frame.type !== "send") {
    throw new Error("Unknown chat command.");
  }
  for (const field of ["allowanceToken", "browserToken", "clientRequestId"]) {
    if (typeof frame[field] !== "string" || !isNonEmpty(frame[field].trim())) {
      throw new Error(`Missing or invalid field ${field}.`);
    }
  }
  if ((frame.clientRequestId as string).trim().length > 128) {
    throw new Error("Request ID exceeds 128 characters.");
  }
  for (const field of ["text", "course", "docId"]) {
    if (typeof frame[field] !== "string") {
      throw new TypeError(`Invalid field ${field}.`);
    }
  }
  for (const field of ["threadId", "retryAssistantMessageId", "sessionToken"]) {
    if (frame[field] !== undefined && frame[field] !== null && typeof frame[field] !== "string") {
      throw new Error(`Invalid field ${field}.`);
    }
  }
  if (Boolean(frame.docId) && !isNonEmpty(String(frame.course).trim())) {
    throw new Error("A document ID requires a course.");
  }
  const quote = frame.quote;
  if (quote !== undefined && quote !== null) {
    if (
      !isRecord(quote) ||
      typeof quote.tex !== "string" ||
      typeof quote.label !== "string" ||
      ["messageId", "blockId", "sectionId"].some(
        (k) => quote[k] !== undefined && typeof quote[k] !== "string",
      )
    ) {
      throw new Error("Invalid quote.");
    }
  } else if (!isNonEmpty(String(frame.text).trim())) {
    throw new Error("Expected a question or quote.");
  }
  return frame as Extract<ClientChatCommand, { type: "send" }>;
}
