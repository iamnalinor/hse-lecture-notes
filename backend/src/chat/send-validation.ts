import { isNonEmpty } from "../text";
import type { TrackedD1 } from "../db";
import type { SendRequest } from "./send-request";

import { policyQuestionLimit } from "../auth/session";
import { courseContextExists } from "../course-repo";
import { messageError, MessageValidationError } from "./message-error";
import { validateAssistantQuote, validateQuoteAgainstCourse } from "./quote-validation";

/**
Checks size limits, course context and quotes for a new request. Existing requests survive
changes to the source and policy, and a retry re-asks the stored question. The question limit is
the policy in force; the refusal names it, so a page can correct the limit it cached with its allowance.
*/
export async function validateNewSend(db: TrackedD1, r: SendRequest): Promise<void> {
  const { policy, retryAssistantMessageId } = r;
  if (r.bodyBytes > policy.maxBodyBytes) {
    throw new MessageValidationError(
      messageError(413, "payload_too_large", "Сообщение превышает допустимый размер."),
    );
  }
  const maxQuestionChars = policyQuestionLimit(policy.maxQuestionChars);
  if (!isNonEmpty(retryAssistantMessageId) && r.questionText.length > maxQuestionChars) {
    throw new MessageValidationError(
      messageError(400, "question_too_long", `Сократи вопрос до ${maxQuestionChars} символов.`, {
        maxQuestionChars,
      }),
    );
  }
  if (
    !isNonEmpty(retryAssistantMessageId) &&
    r.rawQuote !== null &&
    r.rawQuote.tex.length > policy.maxQuoteChars
  ) {
    throw new MessageValidationError(messageError(400, "invalid_quote", "Цитата слишком длинная."));
  }
  if (!isNonEmpty(retryAssistantMessageId) && r.course !== "") {
    if (!(await courseContextExists(db, r.course, r.docId))) {
      throw new MessageValidationError(
        messageError(
          400,
          "invalid_context",
          "Материал не найден. Обнови страницу и выбери материал снова.",
        ),
      );
    }
  }
  if (!isNonEmpty(retryAssistantMessageId) && r.rawQuote !== null) {
    const valid = r.assistantQuote
      ? await validateAssistantQuote(
          db,
          r.frame.threadId ?? null,
          r.rawQuote,
          r.browserId,
          r.identity.telegramId ?? undefined,
        )
      : Boolean(r.docId) && (await validateQuoteAgainstCourse(db, r.course, r.docId, r.rawQuote));
    if (!valid) {
      throw new MessageValidationError(
        messageError(
          400,
          "invalid_quote",
          r.assistantQuote
            ? "Фрагмент не найден в ответе этого диалога"
            : "Фрагмент не найден в текущей версии материала. Обнови страницу и выдели цитату заново.",
        ),
      );
    }
  }
}
