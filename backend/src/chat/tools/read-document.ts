import {
  type DocumentBlockRow,
  listCourseDocumentsCompact,
  listDocumentBlocks,
  readDocumentWithIntro,
} from "../../course-repo";
import type { CodexFunctionTool } from "../../types";
import { courseArg, optionalStringArg } from "./args";
import { classifyChronology } from "./chronology";
import type { ToolArgs, ToolExecutionContext, ToolResult } from "./types";

export const READ_DOCUMENT_TOOL: CodexFunctionTool = {
  type: "function",
  name: "read_document",
  description:
    "Прочитать документ (лекцию, теорию, подготовку). Короткий документ приходит целиком. У длинного — оглавление: разделы и метки блоков без текста; затем читай нужный раздел с section_id или блок через read_block. Без doc_id — список документов курса.",
  parameters: {
    type: "object",
    properties: {
      course: {
        type: "string",
        enum: ["algebra", "calculus", "discrete", "aiya"],
        description:
          "Код курса: calculus — математический анализ (матан), algebra — алгебра, discrete — дискретная математика, aiya — алгоритмы.",
      },
      doc_id: { type: "string", description: "ID документа (например, 07_oct16_primes_fta)." },
      section_id: { type: "string", description: "Опциональный ID раздела внутри документа." },
    },
    required: ["course"],
    additionalProperties: false,
  },
};

type Heading = { id: string; level: number; title?: string };

/** Room left for the runner's own wrapping, so a result is never cut in the middle. */
const OUTPUT_MARGIN = 200;

const compactBlock = (b: DocumentBlockRow) => ({
  anchor_id: b.anchor_id,
  block_kind: b.block_kind,
  title: b.title,
  statement_tex:
    b.statement_tex.length > 600 ? `${b.statement_tex.slice(0, 599).trimEnd()}…` : b.statement_tex,
});

/** One line per block: what to pass to `read_block` and what the block is. */
const blockLine = (b: DocumentBlockRow) => `${b.anchor_id} · ${b.block_kind} · ${b.title}`;

const tocHint = (course: string, docId: string) =>
  `Это оглавление, а не текст: документ целиком не помещается в один ответ. Раздел целиком: read_document с section_id. Один блок полностью, с доказательством: read_block с id «/${course}/${docId}#метка».`;

/**
 * A document too long for one result: its sections with one line per block, no statements. Whole
 * sections that do not fit are named in `omitted_sections`.
 */
function tableOfContents(
  header: { course: string; doc_id: string },
  outline: Heading[],
  blocks: DocumentBlockRow[],
  budget: number,
): string {
  const content = blocks.filter((b) => b.block_kind !== "section");
  const known = new Set(outline.map((h) => h.id));
  const sections = outline.map((h) => ({
    id: h.id,
    title: h.title ?? "",
    level: h.level,
    blocks: content.filter((b) => b.section_id === h.id).map(blockLine),
  }));
  const loose = content.filter((b) => b.section_id === null || !known.has(b.section_id));
  if (loose.length) sections.unshift({ id: "", title: "Вне разделов", level: 1, blocks: loose.map(blockLine) });
  const result = {
    ...header,
    how_to_read: tocHint(header.course, header.doc_id),
    sections: [] as typeof sections,
    omitted_sections: [] as Array<{ id: string; title: string }>,
  };
  for (const section of sections) {
    result.sections.push(section);
    if (JSON.stringify(result).length > budget) {
      result.sections.pop();
      result.omitted_sections.push({ id: section.id, title: section.title });
    }
  }
  return JSON.stringify(result);
}

/** A section too long for one result: whole blocks while they fit, the rest named in `omitted`. */
function sectionInParts(header: object, blocks: DocumentBlockRow[], budget: number): string {
  const result = {
    ...header,
    blocks: [] as ReturnType<typeof compactBlock>[],
    omitted: [] as Array<{ anchor_id: string; block_kind: string; title: string }>,
    how_to_read:
      "Раздел не поместился целиком. Блоки из omitted читай через read_block или по подразделам через read_document с section_id.",
  };
  for (const b of blocks) {
    const omitted = { anchor_id: b.anchor_id, block_kind: b.block_kind, title: b.title };
    if (result.omitted.length) {
      result.omitted.push(omitted);
      continue;
    }
    result.blocks.push(compactBlock(b));
    if (JSON.stringify(result).length > budget) {
      result.blocks.pop();
      result.omitted.push(omitted);
    }
  }
  return JSON.stringify(result);
}

/** The section and all its nested sections, in outline order. */
function sectionWithDescendants(
  outline: Array<{ id: string; level: number }>,
  sectionId: string,
): string[] {
  const sectionIds = [sectionId];
  const index = outline.findIndex((heading) => heading.id === sectionId);
  if (index >= 0) {
    const level = outline[index]!.level;
    for (const heading of outline.slice(index + 1)) {
      if (heading.level <= level) break;
      sectionIds.push(heading.id);
    }
  }
  return sectionIds;
}

export async function runReadDocument(
  ctx: ToolExecutionContext,
  args: ToolArgs,
): Promise<ToolResult> {
  const course = courseArg(args, ctx);
  const docId = optionalStringArg(args, "doc_id");
  const sectionId = optionalStringArg(args, "section_id");

  // Without doc_id: return compact course outline, never the whole course body
  if (!docId) {
    const documents = await listCourseDocumentsCompact(ctx.db, course);
    // One line per document: the catalog is read for every course on the home page, where the
    // context has no course plan (27 of 28 catalog reads in production, 30.11.2026).
    const lines = documents.map((d) => [d.doc_id, d.doc_kind, d.date, d.title].filter(Boolean).join(" · "));
    return {
      output: JSON.stringify({ course, documents: lines }),
      step: { kind: "read", target: `Оглавление ${course}`, state: "done" },
    };
  }

  const doc = await readDocumentWithIntro(ctx.db, course, docId);
  ctx.signal?.throwIfAborted();
  if (!doc) {
    return {
      output: JSON.stringify({ error: `Document not found: ${course}/${docId}` }),
      step: { kind: "read", target: docId, state: "error" },
    };
  }

  const outline = JSON.parse(doc.outline_json) as Heading[];
  const blocks = await listDocumentBlocks(
    ctx.db,
    course,
    docId,
    sectionId ? { id: sectionId, sectionIds: sectionWithDescendants(outline, sectionId) } : null,
  );
  const header = {
    course,
    doc_kind: doc.doc_kind,
    doc_id: doc.doc_id,
    title: doc.title,
    date: doc.date,
    introduction: doc.introduction,
    chronology: classifyChronology(ctx, course, doc.doc_id, doc.order_index),
  };
  const budget = ctx.maxToolOutputChars - OUTPUT_MARGIN;
  const whole = JSON.stringify({ ...header, outline, blocks: blocks.map(compactBlock) });
  let output = whole;
  if (whole.length > budget) {
    output = sectionId
      ? sectionInParts(header, blocks, budget)
      : tableOfContents(header, outline, blocks, budget);
  }
  return {
    output,
    step: {
      kind: "read",
      target: sectionId ? `${doc.title} (${sectionId})` : doc.title,
      state: "done",
    },
  };
}
