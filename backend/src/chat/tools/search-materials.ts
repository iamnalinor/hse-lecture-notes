import type { LlmTool } from "../../types";
import type { ToolArgs, ToolExecutionContext, ToolResult } from "./types";

import { type BlockScope, findBlockByExactId, type SearchBlockRow } from "../../course-repo";
import { codePoints, isNonEmpty } from "../../text";
import { courseArg, optionalStringArg, textArg } from "./args";
import { ownTitle } from "./block-label";
import { classifyChronology } from "./chronology";
import { fitItems, fitText } from "./output-budget";
import { idIfShared, readableLabel } from "./read-block";
import {
  fuseRankings,
  searchFts,
  searchPreparationPages,
  searchProblemsByTheory,
  searchVectors,
  sectionLimit,
} from "./search-retrieval";

export const SEARCH_MATERIALS_TOOL: LlmTool = {
  type: "function",
  name: "search_materials",
  description:
    "Гибридный поиск (FTS5 + семантика) по определениям, теоремам, леммам, задачам, примерам, разделам конспектов и официальным документам ВШЭ (course='legal') и ПУДам, программам учебных дисциплин (course='programs'). Для квизов и других проверочных работ также ищет страницы подготовки по каталогу. Возвращает подходящие блоки: ref (адрес /курс/документ#метка — это и ссылка для ответа, и id для read_block; если у блока есть отдельный id, в read_block передавай его), тип, заголовок, фрагмент и метку chronology. Разделов конспектов в выдаче не больше двух.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Поисковый запрос на русском или точный ID блока (например, thm:lec07:fta).",
      },
      course: {
        type: "string",
        description:
          "Алгебра — algebra, матанализ (матан) — calculus, дискретная математика — discrete, алгоритмы — aiya, C++ — cpp, официальные документы ВШЭ — legal, ПУДы всех курсов (формула оценки, сроки и веса работ, преподаватели) — programs, конспект вне курсов — extra/<курс> (например, extra/vvpi), all — все материалы.",
      },
      doc_kind: {
        type: "string",
        enum: ["lecture", "theory", "prep", "program", "legal"],
        description: "Опциональный фильтр по типу документа.",
      },
      block_kind: {
        type: "string",
        enum: [
          "theorem",
          "lemma",
          "proposition",
          "corollary",
          "definition",
          "axiom",
          "problem",
          "example",
          "remark",
          "ticket",
          "section",
          "clause",
          "legal_section",
        ],
        description:
          "Фильтр по типу блока. Ставь его всегда, когда нужен конкретный тип: задача, пример, определение, теорема. Без фильтра все типы делят одну короткую выдачу, и нужный может в неё не попасть. В query тогда пиши только тему или метод, без слов «задача», «пример». Если прямых совпадений среди задач мало, выдача дополняется задачами документов по этой теме: проверь по фрагменту, что задача подходит.",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
};

function isExactBlockIdQuery(q: string): boolean {
  return /^[a-z]+:[\w:-]+$/i.test(q.trim());
}

function materialLink(row: { course: string; doc_id: string; anchor_id: string }): string {
  return `/${row.course}/${row.doc_id}#${row.anchor_id}`;
}

/** A statement's snippet; a section's is shorter, its text is a lead-in, and `read_document` reads it whole. */
function snippetOf(row: SearchBlockRow): string {
  const max = row.block_kind === "section" ? 200 : 420;
  const chars = codePoints(row.statement_tex);
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`
    : row.statement_tex;
}

/**
One hit. `ref` (`/course/doc_id#anchor`) is both the link for the answer and the id for `read_block`:
it replaces the anchor, the course, the document and its kind. The hashed id comes only when the ref is shared.
*/
function formatSearchItem(ctx: ToolExecutionContext, row: SearchBlockRow) {
  return {
    ...idIfShared(row),
    ref: materialLink(row),
    block_kind: row.block_kind,
    ...ownTitle(row),
    snippet: snippetOf(row),
    chronology: classifyChronology(ctx, row.course, row.doc_id, row.doc_order),
  };
}

/** Fast path: exact block ID lookup without Vectorize or FTS. Null when the query is not an id in scope. */
async function findExactIdMatch(
  ctx: ToolExecutionContext,
  query: string,
  args: ToolArgs,
  scope: BlockScope,
): Promise<null | ToolResult> {
  const exact = await findBlockByExactId(ctx.db, query, scope.course, ctx.currentDocId);
  const explicitCourse = isNonEmpty(optionalStringArg(args, "course")) ? scope.course : null;
  const isInScope =
    exact !== null &&
    (!isNonEmpty(explicitCourse) || explicitCourse === "all" || exact.course === explicitCourse) &&
    (!isNonEmpty(scope.docKind) || exact.doc_kind === scope.docKind) &&
    (!isNonEmpty(scope.blockKind) || exact.block_kind === scope.blockKind);
  if (exact === null || !isInScope) {
    return null;
  }
  // One hit found by its id: with a small budget its snippet gives way, not the hit.
  const { snippet, ...hit } = formatSearchItem(ctx, exact);
  const output = fitText(
    (text) => JSON.stringify({ results: [{ ...hit, snippet: text }], source: "exact_id" }),
    snippet,
    ctx.maxToolOutputChars,
  );
  if (output.length > ctx.maxToolOutputChars) {
    return {
      output: JSON.stringify({ results: [], omitted: 1 }),
      step: { kind: "search", q: query, state: "done", res: [], links: [] },
    };
  }
  return {
    output,
    step: {
      kind: "search",
      q: query,
      state: "done",
      res: [readableLabel(exact)],
      links: [materialLink(exact)],
    },
  };
}

export async function runSearchMaterials(
  ctx: ToolExecutionContext,
  args: ToolArgs,
): Promise<ToolResult> {
  const query = textArg(args, "query").trim();

  if (!isNonEmpty(query)) {
    return {
      output: JSON.stringify({ results: [] }),
      step: { kind: "search", q: "", state: "done", res: [] },
    };
  }

  const scope: BlockScope = {
    course: courseArg(args, ctx),
    docKind: optionalStringArg(args, "doc_kind"),
    blockKind: optionalStringArg(args, "block_kind"),
  };

  if (isExactBlockIdQuery(query)) {
    const exact = await findExactIdMatch(ctx, query, args, scope);
    if (exact !== null) {
      return exact;
    }
  }

  const ftsRows = await searchFts(ctx, query, scope);
  const vecRows = await searchVectors(ctx, query, scope, ftsRows);
  const byTheory = await searchProblemsByTheory(ctx, query, scope, ftsRows);
  const rows = [...fuseRankings(ftsRows, vecRows, sectionLimit(scope)), ...byTheory.rows];

  ctx.signal?.throwIfAborted();
  const pages =
    !isNonEmpty(scope.blockKind) && (!isNonEmpty(scope.docKind) || scope.docKind === "prep")
      ? await searchPreparationPages(ctx, scope.course, query)
      : [];
  const hits = [
    ...pages.map((page) => ({ page, label: page.title, url: page.url })),
    ...rows.map((row) => ({
      item: formatSearchItem(ctx, row),
      label: readableLabel(row),
      url: materialLink(row),
    })),
  ];
  const { kept, output } = fitItems(hits, ctx.maxToolOutputChars, (shown, omitted) => ({
    documents: shown.flatMap((hit) => ("page" in hit ? [hit.page] : [])),
    results: shown.flatMap((hit) => ("item" in hit ? [hit.item] : [])),
    usedSemantic: vecRows.length > 0 || byTheory.usedSemantic,
    ...(omitted > 0 && { omitted }),
  }));
  const visible = kept.slice(0, 3);
  const more = kept.length - visible.length;

  return {
    output,
    step: {
      kind: "search",
      q: query,
      state: "done",
      res: visible.map((hit) => hit.label),
      links: visible.map((hit) => hit.url),
      ...(more > 0 && { more }),
    },
  };
}
