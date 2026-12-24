import type { TrackedD1 } from "../db";
import type { ClientChatCommand, Env, QuotePayload, ServicePolicy } from "../types";

import { verifyCaptchaAllowance } from "../allowance/captcha";
import { resolveBrowserToken } from "../auth/session";
import { sha256Hex } from "../crypto";
import { clientIp, normalizeIpAddress } from "../http/ip-address";
import { MAX_CHAT_BODY_BYTES, readBoundedText } from "../http/request-json";
import { loadPolicy } from "../quotas/policy";
import { isNonEmpty } from "../text";
import { parseClientFrame } from "./client-frame";
import { type ChatIdentity, type ChatIdentityRefusal, resolveChatIdentity } from "./identity";
import { messageError } from "./message-error";

/** A `send` command that has been read, authenticated and normalized, ready to be admitted. */
export type SendRequest = {
  frame: Extract<ClientChatCommand, { type: "send" }>;
  bodyBytes: number;
  browserId: string;
  /** The account of this request, read from the session of its frame. */
  identity: ChatIdentity;
  policy: ServicePolicy;
  clientIp: string;
  questionText: string;
  course: string;
  docId: string;
  clientRequestId: string;
  /** The quote as the client sent it, validated later against the source it names. */
  rawQuote: null | QuotePayload;
  retryAssistantMessageId: null | string;
  /** The quote points at an earlier assistant message instead of course material. */
  assistantQuote: boolean;
  /** The quote as stored with the question. */
  quote: null | QuotePayload;
  payloadHash: string;
};

type Parsed<T> = { response: Response } | { value: T };

async function readSendCommand(
  request: Request,
): Promise<Parsed<{ frame: SendRequest["frame"]; bodyBytes: number }>> {
  const body = await readBoundedText(request, MAX_CHAT_BODY_BYTES);
  if (body === null) {
    return {
      response: messageError(413, "payload_too_large", "Сообщение превышает допустимый размер."),
    };
  }
  let frame: ClientChatCommand;
  try {
    frame = parseClientFrame(body.text);
  } catch (error) {
    return {
      response:
        error instanceof SyntaxError
          ? messageError(400, "invalid_json", "Не удалось прочитать JSON сообщения.")
          : messageError(
              400,
              "invalid_frame",
              "Не удалось прочитать сообщение. Обнови страницу и попробуй ещё раз.",
            ),
    };
  }
  return frame.type === "send"
    ? { value: { frame, bodyBytes: body.bytes } }
    : { response: messageError(400, "invalid_frame", "Ожидается вопрос для чата.") };
}

/** Everything that decides the idempotency of a request: the same id with another payload is a conflict. */
async function hashPayload(
  frame: SendRequest["frame"],
  parts: {
    retryAssistantMessageId: null | string;
    course: string;
    docId: string;
    questionText: string;
    quote: null | QuotePayload;
  },
): Promise<string> {
  const { quote } = parts;
  return await sha256Hex(
    JSON.stringify({
      threadId: frame.threadId ?? null,
      retryAssistantMessageId: parts.retryAssistantMessageId,
      course: parts.course,
      docId: parts.docId,
      text: parts.questionText,
      quote:
        quote === null
          ? null
          : {
              blockId: quote.blockId ?? null,
              messageId: quote.messageId ?? null,
              label: quote.label,
              tex: quote.tex,
            },
    }),
  );
}

/** A verified allowance that still cannot name its account: the page must reload, or the session is gone. */
function identityRefusal(refusal: ChatIdentityRefusal): Response {
  return refusal === "session_expired"
    ? messageError(
        401,
        "session_expired",
        "Сессия истекла. Отправь вопрос еще раз как гость или войди заново.",
      )
    : messageError(
        400,
        "client_update_required",
        "Эта версия страницы использует старый протокол чата (HTTP 400). Скопируй вопрос и обнови страницу.",
      );
}

/** Browser token, allowance and session of a `send` command, each checked before the next. */
async function authenticateSend(
  env: Env,
  db: TrackedD1,
  frame: SendRequest["frame"],
): Promise<Parsed<{ browserId: string; identity: ChatIdentity }>> {
  const btCheck = await resolveBrowserToken(env.BROWSER_TOKEN_SECRET, frame.browserToken);
  if (btCheck.status === "missing") {
    return { response: messageError(401, "browser_token_required", "Подтверди доступ к чату.") };
  }
  const allowance = await verifyCaptchaAllowance(env, frame.allowanceToken);
  // Only this browser's own allowance opens the chat: another browser's is refused like a missing one.
  if (allowance?.browserId !== btCheck.browserId) {
    return {
      response: messageError(401, "allowance_expired", "Пропуск в чат истек. Попробуй еще раз."),
    };
  }
  const identity = await resolveChatIdentity({
    allowance,
    db,
    env,
    sessionToken: frame.sessionToken,
  });
  return typeof identity === "string"
    ? { response: identityRefusal(identity) }
    : { value: { browserId: btCheck.browserId, identity } };
}

export async function readSendRequest(
  env: Env,
  db: TrackedD1,
  request: Request,
): Promise<Parsed<SendRequest>> {
  const command = await readSendCommand(request);
  if ("response" in command) {
    return command;
  }
  const { frame, bodyBytes } = command.value;
  const auth = await authenticateSend(env, db, frame);
  if ("response" in auth) {
    return auth;
  }
  const policy = await loadPolicy(db);
  const requestIp = normalizeIpAddress(clientIp(request));
  const questionText = frame.text.trim();
  const course = frame.course.trim();
  const docId = frame.docId.trim();
  const clientRequestId = frame.clientRequestId.trim();
  const rawQuote = frame.quote ?? null;
  const retryId = frame.retryAssistantMessageId?.trim();
  const retryAssistantMessageId = isNonEmpty(retryId) ? retryId : null;
  const isAssistantQuote =
    !isNonEmpty(retryAssistantMessageId) && rawQuote?.messageId !== undefined;
  if (isAssistantQuote && (isNonEmpty(rawQuote.blockId) || isNonEmpty(rawQuote.sectionId))) {
    return {
      response: messageError(400, "invalid_quote", "Фрагмент не найден в ответе этого диалога"),
    };
  }
  const quote = isAssistantQuote
    ? { messageId: rawQuote.messageId, label: "Ответ ассистента", tex: rawQuote.tex }
    : rawQuote;
  const payloadHash = await hashPayload(frame, {
    retryAssistantMessageId,
    course,
    docId,
    questionText,
    quote,
  });
  return {
    value: {
      frame,
      bodyBytes,
      browserId: auth.value.browserId,
      identity: auth.value.identity,
      policy,
      clientIp: requestIp,
      questionText,
      course,
      docId,
      clientRequestId,
      rawQuote,
      retryAssistantMessageId,
      assistantQuote: isAssistantQuote,
      quote,
      payloadHash,
    },
  };
}
