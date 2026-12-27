import type { LlmTool } from "../../types";
import type { ToolArgs, ToolExecutionContext, ToolResult } from "./types";

import {
  type DocumentBlockRow,
  listCourseDocumentsCompact,
  listDocumentBlocks,
  readDocumentWithIntro,
} from "../../course-repo";
import { defined } from "../../defined";
import { isNonEmpty } from "../../text";
import { courseArg, optionalStringArg } from "./args";
import { classifyChronology } from "./chronology";
import { fitItems } from "./output-budget";

export const READ_DOCUMENT_TOOL: LlmTool = {
  type: "function",
  name: "read_document",
  description:
    "Прочитать документ (лекцию, теорию, подготовку, ПУД, официальный документ ВШЭ). Короткий документ приходит целиком. У длинного — оглавление: разделы и метки блоков без текста; затем читай нужный раздел с section_id или блок/пункт через read_block. Без doc_id — список документов курса или раздела legal, programs.",
  parameters: {
    type: "object",
    properties: {
      course: {
        type: "string",
        description:
          "Код курса или раздела: calculus — математический анализ (матан), algebra — алгебра, discrete — дискретная математика, aiya — алгоритмы, cpp — C++, legal — официальные документы ВШЭ, programs — ПУДы (программы учебных дисциплин) всех курсов; конспект вне курсов — extra/<курс> из его ref (например, extra/vvpi).",
      },
      doc_id: {
        type: "string",
        description:
          "ID документа (например, 07_oct16_primes_fta). В programs — код курса (calculus).",
      },
      section_id: { type: "string", description: "Опциональный ID раздела внутри документа." },
    },
    required: ["course"],
    additionalProperties: false,
  },
};

type Heading = { id: string; level: number; title?: string };

const COMPACT_STATEMENT_LIMIT = 600;

/** The prose of a section as a whole: a table of contents has its heading already. */
const isSectionAggregate = (b: DocumentBlockRow): boolean =>
  b.block_kind === "section" || (b.block_kind === "legal_section" && b.anchor_id === b.section_id);

/**
The anchors that name more than one of the blocks: those without a label of their own have the anchor of
their section, and so has its prose. `read_block` needs the unique id of such a block.
*/
function sharedAnchors(blocks: DocumentBlockRow[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set([""]);
  for (const { anchor_id: anchor } of blocks) {
    (seen.has(anchor) ? shared : seen).add(anchor);
  }
  return shared;
}

/** A syllabus is a few short sections, and a formula or a table cut in the middle is of no use: it stays whole. */
const statementLimit = (docKind: string): number =>
  docKind === "program" ? Infinity : COMPACT_STATEMENT_LIMIT;

const compactBlock = (b: DocumentBlockRow, limit: number, shared: Set<string>) => {
  const isTruncated = b.statement_tex.length > limit;
  return {
    ...(shared.has(b.anchor_id) && { id: b.id }),
    anchor_id: b.anchor_id,
    block_kind: b.block_kind,
    title: b.title,
    statement_tex: isTruncated
      ? `${b.statement_tex.slice(0, limit - 1).trimEnd()}…`
      : b.statement_tex,
    ...(isTruncated && { truncated: true }),
  };
};

/** One line per block: what to pass to `read_block` and what the block is. */
const blockLine = (b: DocumentBlockRow, shared: Set<string>) =>
  `${shared.has(b.anchor_id) ? b.id : b.anchor_id} · ${b.block_kind} · ${b.title}`;

const tocHint = (course: string, docId: string) =>
  `Это оглавление, а не текст: документ целиком не помещается в один ответ. Раздел целиком: read_document с section_id. Один блок полностью, с доказательством: read_block с id «/${course}/${docId}#метка», а если вместо метки стоит block:…, то с ним.`;

/** Adds `item` to `list` when `result` still fits in `budget`; otherwise leaves both as they were. */
function didPushIfFits<T>(result: object, list: T[], item: T, budget: number): boolean {
  list.push(item);
  if (JSON.stringify(result).length <= budget) {
    return true;
  }
  list.pop();
  return false;
}

/**
When `more_omitted` grows wider (9 → 10, 99 → 100), items already pushed under `more_omitted: 0`
can push the JSON a few characters over `budget`. Drop the tail of `named` (then `items`) until it fits.
*/
function trimToBudget(
  result: { more_omitted: number },
  lists: { readonly items: unknown[]; readonly named: unknown[] },
  budget: number,
): string {
  let { more_omitted: more } = result;
  let output = JSON.stringify(result);
  while (output.length > budget && (lists.named.length > 0 || lists.items.length > 0)) {
    if (lists.named.length > 0) {
      lists.named.pop();
    } else {
      lists.items.pop();
    }
    more += 1;
    output = JSON.stringify({ ...result, more_omitted: more });
  }
  return output;
}

/**
A document too long for one result: its sections with one line per block, no statements. Whole
sections that do not fit are named in `omitted_sections` while the names fit; the rest are
only counted in `more_omitted`.
*/
function tableOfContents(
  header: { course: string; doc_id: string },
  outline: Heading[],
  blocks: DocumentBlockRow[],
  budget: number,
): string {
  const shared = sharedAnchors(blocks);
  const content = blocks.filter((b) => !isSectionAggregate(b));
  const known = new Set(outline.map((h) => h.id));
  const sections = outline.map((h) => ({
    id: h.id,
    title: h.title ?? "",
    level: h.level,
    blocks: content.filter((b) => b.section_id === h.id).map((block) => blockLine(block, shared)),
  }));
  const loose = content.filter((b) => b.section_id === null || !known.has(b.section_id));
  if (loose.length > 0) {
    sections.unshift({
      id: "",
      title: "Вне разделов",
      level: 1,
      blocks: loose.map((block) => blockLine(block, shared)),
    });
  }
  const result = {
    ...header,
    how_to_read: tocHint(header.course, header.doc_id),
    sections: [] as typeof sections,
    omitted_sections: [] as { id: string; title: string }[],
    more_omitted: 0,
  };
  for (const section of sections) {
    if (didPushIfFits(result, result.sections, section, budget)) {
      continue;
    }
    const omitted = { id: section.id, title: section.title };
    if (
      result.more_omitted > 0 ||
      !didPushIfFits(result, result.omitted_sections, omitted, budget)
    ) {
      result.more_omitted += 1;
    }
  }
  return trimToBudget(result, { items: result.sections, named: result.omitted_sections }, budget);
}

/**
A section too long for one result: whole blocks while they fit, the rest named in `omitted` while
the names fit, and only counted in `more_omitted` after that.
*/
function sectionInParts(
  header: { doc_kind: string },
  blocks: DocumentBlockRow[],
  budget: number,
): string {
  const limit = statementLimit(header.doc_kind);
  const shared = sharedAnchors(blocks);
  const result = {
    ...header,
    blocks: [] as ReturnType<typeof compactBlock>[],
    omitted: [] as { id?: string; anchor_id: string; block_kind: string; title: string }[],
    more_omitted: 0,
    how_to_read:
      "Раздел не поместился целиком. Блоки из omitted и сокращенные (truncated) читай через read_block, по id, если он указан; если more_omitted больше нуля, остальные блоки без названий — читай подразделы через read_document с section_id.",
  };
  for (const b of blocks) {
    const isOmitting = result.omitted.length > 0 || result.more_omitted > 0;
    if (
      !isOmitting &&
      didPushIfFits(result, result.blocks, compactBlock(b, limit, shared), budget)
    ) {
      continue;
    }
    const omitted = {
      ...(shared.has(b.anchor_id) && { id: b.id }),
      anchor_id: b.anchor_id,
      block_kind: b.block_kind,
      title: b.title,
    };
    if (result.more_omitted > 0 || !didPushIfFits(result, result.omitted, omitted, budget)) {
      result.more_omitted += 1;
    }
  }
  return trimToBudget(result, { items: result.blocks, named: result.omitted }, budget);
}

/** The section and all its nested sections, in outline order. */
function sectionWithDescendants(
  outline: { id: string; level: number }[],
  sectionId: string,
): string[] {
  const sectionIds = [sectionId];
  const index = outline.findIndex((heading) => heading.id === sectionId);
  if (index !== -1) {
    const { level } = defined(outline[index]);
    const following = outline.slice(index + 1);
    for (const heading of following) {
      if (heading.level <= level) {
        break;
      }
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

  // Without doc_id: return compact course outline, never the whole course body
  if (!isNonEmpty(docId)) {
    const documents = await listCourseDocumentsCompact(ctx.db, course);
    // One line per document: the catalog is read for every course on the home page, where the
    // context has no course plan (27 of 28 catalog reads in production, 30.11.2026).
    const lines = documents.map((d) =>
      [d.doc_id, d.doc_kind, d.date, d.title].filter(Boolean).join(" · "),
    );
    const { output } = fitItems(lines, ctx.maxToolOutputChars, (shown, omitted) => ({
      course,
      documents: shown,
      ...(omitted > 0 && { omitted }),
    }));
    return {
      output,
      step: { kind: "read", target: `Оглавление ${course}`, state: "done" },
    };
  }

  const sectionId = optionalStringArg(args, "section_id");
  const doc = await readDocumentWithIntro(ctx.db, course, docId);
  ctx.signal?.throwIfAborted();
  if (doc === null) {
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
    isNonEmpty(sectionId)
      ? { id: sectionId, sectionIds: sectionWithDescendants(outline, sectionId) }
      : null,
  );
  const shared = sharedAnchors(blocks);
  const header = {
    course,
    doc_kind: doc.doc_kind,
    doc_id: doc.doc_id,
    title: doc.title,
    date: doc.date,
    introduction: doc.introduction,
    chronology: classifyChronology(ctx, course, doc.doc_id, doc.order_index),
  };
  const budget = ctx.maxToolOutputChars;
  const whole = JSON.stringify({
    ...header,
    outline,
    blocks: blocks.map((block) => compactBlock(block, statementLimit(doc.doc_kind), shared)),
  });
  let output = whole;
  if (whole.length > budget) {
    output = isNonEmpty(sectionId)
      ? sectionInParts(header, blocks, budget)
      : tableOfContents(header, outline, blocks, budget);
  }
  if (output.length > budget) {
    // The end of the turn: not even the frame of the reply fits.
    output = JSON.stringify({ course, doc_id: doc.doc_id, truncated: true });
  }
  return {
    output,
    step: {
      kind: "read",
      target: isNonEmpty(sectionId) ? `${doc.title} (${sectionId})` : doc.title,
      state: "done",
    },
  };
}
