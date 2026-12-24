import type { TrackedD1 } from "../db";

import { listCourseDocuments } from "../course-repo";
import { isNonEmpty } from "../text";
import { SYSTEM_PROMPT } from "./system-prompt";

// =============================================================================
// =============================================================================

export async function buildSystemPrompt(
  db: TrackedD1,
  course: string,
  docId: string,
): Promise<{
  instructions: string;
  context: string;
  outline: string;
  currentDocOrder: number;
  currentDocTitle: string;
}> {
  const documents = course === "" ? [] : await listCourseDocuments(db, course);

  let currentDocOrder = 0;
  let currentDocTitle = docId;

  const outlineLines: string[] = [];
  for (const d of documents) {
    const isCurrent = d.doc_id === docId;
    if (isCurrent) {
      currentDocOrder = d.order_index;
      currentDocTitle = d.title;
    }
    const marker = isCurrent ? "  ← МЫ ЗДЕСЬ" : "";
    outlineLines.push(`- [${d.doc_kind}] ${d.doc_id}: ${d.title}${marker}`);
  }

  const outlineHeader = course === "legal" ? "ДОКУМЕНТЫ ВШЭ (legal)" : `ПЛАН КУРСА (${course})`;
  const outlineSection =
    outlineLines.length > 0 ? `\n\n${outlineHeader}:\n${outlineLines.join("\n")}` : "";
  let pageContext =
    "Студент на главной странице. Курс и документ не выбраны. По умолчанию поиск охватывает все курсы и документы ВШЭ. Для read_document указывай курс или legal из результатов поиска.";
  if (course === "legal" && isNonEmpty(docId)) {
    pageContext = `Студент читает официальный документ ВШЭ «${currentDocTitle}» (legal/${docId}). Отвечай строго по тексту документа и связанных локальных актов ВШЭ, указывая точные номера пунктов со ссылками вида [п. 156](#p_156) или [п. 2.1](/legal/withdrawal#p_2_1).`;
  } else if (course === "legal") {
    pageContext =
      "Студент открыл раздел «Документы ВШЭ» (legal). Конкретный документ не выбран. Ищи по course='legal' и давай ссылки на точные пункты документов.";
  } else if (isNonEmpty(docId)) {
    pageContext = `Студент открыл документ «${currentDocTitle}» (${course}/${docId}). Отдавай приоритет текущей и более ранним лекциям. Если блок помечен later_in_course, предупреди, что это будет позже в курсе.`;
  } else if (isNonEmpty(course)) {
    pageContext = `Студент на странице курса ${course}. Конкретный документ не выбран. Не предполагай, какие темы уже пройдены.`;
  }

  return {
    instructions: SYSTEM_PROMPT,
    context: pageContext,
    outline: outlineSection,
    currentDocOrder,
    currentDocTitle,
  };
}
