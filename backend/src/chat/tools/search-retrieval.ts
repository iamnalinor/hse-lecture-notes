import type { ToolExecutionContext } from "./types";

import {
  type BlockScope,
  findVectorizedBlocksByIds,
  listPreparationPages,
  listProblemsNearBlocks,
  type PreparationPageRow,
  prepareFtsSearch,
  type SearchBlockRow,
} from "../../course-repo";
import { buildFtsMatchQuery, tokenizeAndStem } from "../../stemmer";
import { isNonEmpty } from "../../text";
import searchPolicy from "./search-policy.json";

/** Candidate retrieval for `search_materials`: full-text, vector, their rank fusion, preparation pages. */

const FTS_LIMIT = 12;
const VECTOR_TOP_K = 10;
const RRF_K = 60;
const MERGED_LIMIT = 8;
/**
Sections are long lead-ins, not statements: in production they took 60% of the hits and most of the
top three (30.11.2026). At most this many come; the reading guides of a lecture never do.
*/
const MAX_SECTIONS = 2;
/** Documents whose problems top up a poor full-text result, see `searchProblemsByTheory`. */
const MAX_PROBLEM_DOCUMENTS = 3;
const SERVICE_SECTIONS = new Set(searchPolicy.serviceSections);
/** Kinds the exporter gives no vectors: a semantic query for them would only spend the quota. */
const FULL_TEXT_ONLY_KINDS = new Set(searchPolicy.fullTextOnlyKinds);

/** Syllabi are found by words alone: the exporter gives them no vectors (`syllabus_document`). */
const isSyllabusScope = ({ course, docKind }: BlockScope): boolean =>
  course === "programs" || docKind === "program";

/**
What SQLite says about a query FTS5 cannot parse. A missing column is never that: every token of the query is
quoted, so such an error means a broken schema and is reported.
*/
const MALFORMED_QUERY = /fts5: |malformed MATCH|unterminated string|unknown special query/iu;

/**
FTS5 search; a malformed query yields no rows. Retries with OR when AND matches nothing. A storage failure is an error:
"nothing found" would tell the student that the material does not exist.
*/
export async function searchFts(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
): Promise<SearchBlockRow[]> {
  const ftsQuery = buildFtsMatchQuery(query);
  const rows: SearchBlockRow[] = [];
  if (!isNonEmpty(ftsQuery)) {
    return rows;
  }
  try {
    const search = prepareFtsSearch(ctx.db, scope, FTS_LIMIT);
    rows.push(...(await search(ftsQuery)));
    ctx.signal?.throwIfAborted();
    if (rows.length === 0 && ftsQuery.includes(" AND ")) {
      rows.push(...(await search(buildFtsMatchQuery(query, "OR"))));
    }
  } catch (error) {
    ctx.signal?.throwIfAborted();
    if (!(error instanceof Error && MALFORMED_QUERY.test(error.message))) {
      throw error;
    }
  }
  return rows;
}

/**
Optional Vectorize semantic search (graceful fallback to FTS5 on quota/error).
Skipped when FTS5 already found a strong exact title match, to save Free quota.
*/
export async function searchVectors(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
  ftsRows: SearchBlockRow[],
): Promise<SearchBlockRow[]> {
  if (
    isSyllabusScope(scope) ||
    (isNonEmpty(scope.blockKind) && FULL_TEXT_ONLY_KINDS.has(scope.blockKind))
  ) {
    return [];
  }
  const normQ = query.toLowerCase();
  const hasExactTitleMatch = ftsRows.some((r) => r.title.toLowerCase().includes(normQ));
  const rows: SearchBlockRow[] = [];
  if (hasExactTitleMatch || ctx.env.VECTORIZE === undefined || ctx.env.AI === undefined) {
    return rows;
  }

  ctx.signal?.throwIfAborted();
  try {
    const emb = (await ctx.env.AI.run(
      "@cf/baai/bge-m3" as keyof AiModels,
      {
        text: [query],
      } as Record<string, unknown>,
      { signal: ctx.signal },
    )) as null | undefined | { data?: number[][] };
    ctx.signal?.throwIfAborted();
    const vector = emb?.data?.[0];
    if (vector !== undefined && vector.length > 0) {
      const filter: Record<string, string> = {};
      if (isNonEmpty(scope.course) && scope.course !== "all") {
        filter.course = scope.course;
      }
      if (isNonEmpty(scope.docKind)) {
        filter.doc_kind = scope.docKind;
      }
      if (isNonEmpty(scope.blockKind)) {
        filter.block_kind = scope.blockKind;
      }
      const vecRes = await ctx.env.VECTORIZE.query(vector, {
        topK: VECTOR_TOP_K,
        ...(Object.keys(filter).length > 0 && { filter }),
        returnMetadata: "all",
      });
      ctx.signal?.throwIfAborted();
      const candidates = vecRes.matches
        .filter((match) => typeof match.id === "string" && match.id.length > 0)
        .slice(0, VECTOR_TOP_K);

      if (candidates.length > 0) {
        const confirmed = await findVectorizedBlocksByIds(
          ctx.db,
          candidates.map((match) => match.id),
          scope,
        );
        const byId = new Map(confirmed.map((row) => [row.id, row]));
        for (const { id, metadata } of candidates) {
          const row = byId.get(id);
          if (isNonEmpty(row?.content_hash) && row.content_hash === metadata?.content_hash) {
            rows.push(row);
          }
        }
      }
    }
  } catch {
    ctx.signal?.throwIfAborted();
    // Automatic fallback to FTS5 if Vectorize or Workers AI quota is exhausted
  }
  return rows;
}

/**
Problems have no vectors, and a topic («комбинаторика») is often missing from their text. When
full-text search leaves room, the same query over blocks of every kind names the documents, and their
problems fill the rest: one from each document in turn, those of the matching sections first.
*/
export async function searchProblemsByTheory(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
  ftsRows: SearchBlockRow[],
): Promise<{ rows: SearchBlockRow[]; usedSemantic: boolean }> {
  const room = MERGED_LIMIT - ftsRows.length;
  if (scope.blockKind !== "problem" || room <= 0) {
    return { rows: [], usedSemantic: false };
  }
  const anyKind = { ...scope, blockKind: null };
  const byWords = await searchFts(ctx, query, anyKind);
  const byMeaning = await searchVectors(ctx, query, anyKind, byWords);
  const theory = fuseRankings(byWords, byMeaning);
  if (theory.length === 0) {
    return { rows: [], usedSemantic: false };
  }
  let problems: SearchBlockRow[];
  try {
    problems = await listProblemsNearBlocks(
      ctx.db,
      theory.map((row) => row.id),
    );
  } catch {
    ctx.signal?.throwIfAborted();
    // The problems found by their own words are still a result
    return { rows: [], usedSemantic: false };
  }
  const found = new Set(ftsRows.map((row) => row.id));
  const documentKey = (row: SearchBlockRow): string =>
    `${row.course}/${row.doc_kind}/${row.doc_id}`;
  const documents = [...new Set(theory.map((row) => documentKey(row)))]
    .map((key) => problems.filter((row) => documentKey(row) === key && !found.has(row.id)))
    .filter((rows) => rows.length > 0)
    .slice(0, MAX_PROBLEM_DOCUMENTS);
  const rows = Array.from({ length: room }, (_, i) =>
    documents.flatMap((candidates) => candidates.slice(i, i + 1)),
  )
    .flat()
    .slice(0, room);
  return { rows, usedSemantic: rows.length > 0 && byMeaning.length > 0 };
}

/** A syllabus consists of sections only, so a search among syllabi must not limit them. */
export const sectionLimit = (scope: BlockScope): number =>
  isSyllabusScope(scope) ? MERGED_LIMIT : MAX_SECTIONS;

/** Reciprocal Rank Fusion (RRF) of the two rankings, best first, with sections limited. */
export function fuseRankings(
  ftsRows: SearchBlockRow[],
  vecRows: SearchBlockRow[],
  maxSections = MAX_SECTIONS,
): SearchBlockRow[] {
  const scoreById = new Map<string, { score: number; row: SearchBlockRow }>();
  for (const rows of [ftsRows, vecRows]) {
    for (const [i, row] of rows.entries()) {
      const prev = scoreById.get(row.id);
      const add = 1 / (RRF_K + i + 1);
      scoreById.set(row.id, { score: (prev?.score ?? 0) + add, row });
    }
  }
  let sections = 0;
  return scoreById
    .values()
    .toArray()
    .toSorted((a, b) => b.score - a.score)
    .map((entry) => entry.row)
    .filter((row) => {
      if (row.block_kind !== "section") {
        return true;
      }
      if (SERVICE_SECTIONS.has(row.title) || sections >= maxSections) {
        return false;
      }
      sections++;
      return true;
    })
    .slice(0, MERGED_LIMIT);
}

function titleTerms(text: string): Set<string> {
  return new Set([
    ...tokenizeAndStem(text).filter((word) => word.length > 2),
    ...(text.match(/\d+/g) ?? []),
  ]);
}

/** Preparation pages whose title shares words with the query (quizzes and other checks), best five. */
export async function searchPreparationPages(
  ctx: ToolExecutionContext,
  course: string,
  query: string,
): Promise<(PreparationPageRow & { url: string })[]> {
  const words = titleTerms(query);
  const rows = await listPreparationPages(ctx.db, course);
  return rows
    .map((page) => {
      const titleWords = titleTerms(page.title);
      const score = [...words].filter((word) => titleWords.has(word)).length;
      return { page, score };
    })
    .filter((hit) => hit.score > 0)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ page }) => ({ ...page, url: `/${page.course}/${page.doc_id}` }));
}
