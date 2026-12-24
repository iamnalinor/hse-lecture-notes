import {
  findVectorizedBlocksByIds,
  listProblemsOfDocuments,
  listPreparationPages,
  prepareFtsSearch,
  type BlockScope,
  type SearchBlockRow,
} from "../../course-repo";
import { buildFtsMatchQuery, tokenizeAndStem } from "../../stemmer";
import searchPolicy from "./search-policy.json";
import type { ToolExecutionContext } from "./types";

/** Candidate retrieval for `search_materials`: full-text, vector, their rank fusion, preparation pages. */

const FTS_LIMIT = 12;
const VECTOR_TOP_K = 10;
const RRF_K = 60;
const MERGED_LIMIT = 8;
/**
 * Sections are long lead-ins, not statements: in production they took 60% of the hits and most of the
 * top three (30.11.2026). At most this many come; the reading guides of a lecture never do.
 */
const MAX_SECTIONS = 2;
/** Lectures whose problems top up a poor full-text result, see `searchProblemsByTheory`. */
const MAX_PROBLEM_DOCUMENTS = 3;
const SERVICE_SECTIONS = new Set(searchPolicy.serviceSections);
/** Kinds the exporter gives no vectors: a semantic query for them would only spend the quota. */
const FULL_TEXT_ONLY_KINDS = new Set(searchPolicy.fullTextOnlyKinds);

/** FTS5 search; a malformed query yields no rows. Retries with OR when AND matches nothing. */
export async function searchFts(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
): Promise<SearchBlockRow[]> {
  const ftsQuery = buildFtsMatchQuery(query);
  const rows: SearchBlockRow[] = [];
  if (!ftsQuery) return rows;
  try {
    const search = prepareFtsSearch(ctx.db, scope, FTS_LIMIT);
    rows.push(...(await search(ftsQuery)));
    ctx.signal?.throwIfAborted();
    if (!rows.length && ftsQuery.includes(" AND ")) {
      rows.push(...(await search(buildFtsMatchQuery(query, "OR"))));
    }
  } catch {
    // Malformed FTS query fallback: continue cleanly
  }
  return rows;
}

/**
 * Optional Vectorize semantic search (graceful fallback to FTS5 on quota/error).
 * Skipped when FTS5 already found a strong exact title match, to save Free quota.
 */
export async function searchVectors(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
  ftsRows: SearchBlockRow[],
): Promise<SearchBlockRow[]> {
  if (scope.blockKind && FULL_TEXT_ONLY_KINDS.has(scope.blockKind)) return [];
  const normQ = query.toLowerCase();
  const hasExactTitleMatch = ftsRows.some((r) => r.title.toLowerCase().includes(normQ));
  const rows: SearchBlockRow[] = [];
  if (hasExactTitleMatch || !ctx.env.VECTORIZE || !ctx.env.AI) return rows;

  ctx.signal?.throwIfAborted();
  try {
    const emb = (await ctx.env.AI.run(
      "@cf/baai/bge-m3" as keyof AiModels,
      {
        text: [query],
      } as Record<string, unknown>,
      { signal: ctx.signal },
    )) as { data?: number[][] };
    ctx.signal?.throwIfAborted();
    const vector = emb?.data?.[0];
    if (vector && vector.length > 0) {
      const filter: Record<string, string> = {};
      if (scope.course && scope.course !== "all") filter.course = scope.course;
      if (scope.docKind) filter.doc_kind = scope.docKind;
      if (scope.blockKind) filter.block_kind = scope.blockKind;
      const vecRes = await ctx.env.VECTORIZE.query(vector, {
        topK: VECTOR_TOP_K,
        ...(Object.keys(filter).length ? { filter } : {}),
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
          if (row?.content_hash && row.content_hash === metadata?.["content_hash"]) rows.push(row);
        }
      }
    }
  } catch {
    // Automatic fallback to FTS5 if Vectorize or Workers AI quota is exhausted
  }
  return rows;
}

/**
Problems have no vectors, and a topic («комбинаторика») is often missing from their text. When
full-text search leaves room, the same query over blocks of every kind names the lectures, and their
problems fill the rest: one from each lecture in turn, in the order of the notes.
*/
export async function searchProblemsByTheory(
  ctx: ToolExecutionContext,
  query: string,
  scope: BlockScope,
  ftsRows: SearchBlockRow[],
): Promise<SearchBlockRow[]> {
  const room = MERGED_LIMIT - ftsRows.length;
  if (scope.blockKind !== "problem" || room <= 0) return [];
  const anyKind = { ...scope, blockKind: null };
  const byWords = await searchFts(ctx, query, anyKind);
  const theory = fuseRankings(byWords, await searchVectors(ctx, query, anyKind, byWords));
  if (theory.length === 0) return [];
  const problems = await listProblemsOfDocuments(ctx.db, theory);
  const found = new Set(ftsRows.map((row) => row.id));
  const documentKey = (row: SearchBlockRow): string => `${row.course}/${row.doc_id}`;
  const lectures = [...new Set(theory.map(documentKey))]
    .map((key) => problems.filter((row) => documentKey(row) === key && !found.has(row.id)))
    .filter((rows) => rows.length > 0)
    .slice(0, MAX_PROBLEM_DOCUMENTS);
  return Array.from({ length: room }, (_, i) => lectures.flatMap((rows) => rows.slice(i, i + 1)))
    .flat()
    .slice(0, room);
}

/** Reciprocal Rank Fusion (RRF) of the two rankings, best first, with sections limited. */
export function fuseRankings(
  ftsRows: SearchBlockRow[],
  vecRows: SearchBlockRow[],
): SearchBlockRow[] {
  const scoreById = new Map<string, { score: number; row: SearchBlockRow }>();
  for (const rows of [ftsRows, vecRows]) {
    rows.forEach((row, i) => {
      const prev = scoreById.get(row.id);
      const add = 1 / (RRF_K + i + 1);
      scoreById.set(row.id, { score: (prev?.score ?? 0) + add, row });
    });
  }
  let sections = 0;
  return Array.from(scoreById.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.row)
    .filter((row) => {
      if (row.block_kind !== "section") return true;
      if (SERVICE_SECTIONS.has(row.title) || sections >= MAX_SECTIONS) return false;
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
) {
  const words = titleTerms(query);
  const rows = await listPreparationPages(ctx.db, course);
  return rows
    .map((page) => {
      const titleWords = titleTerms(page.title);
      const score = [...words].filter((word) => titleWords.has(word)).length;
      return { page, score };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ page }) => ({ ...page, url: `/${page.course}/${page.doc_id}` }));
}
