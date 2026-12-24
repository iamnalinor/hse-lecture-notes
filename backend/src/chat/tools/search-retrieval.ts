import type { ToolExecutionContext } from "./types";

import {
  type BlockScope,
  findVectorizedBlocksByIds,
  listPreparationPages,
  type PreparationPageRow,
  prepareFtsSearch,
  type SearchBlockRow,
} from "../../course-repo";
import { buildFtsMatchQuery, tokenizeAndStem } from "../../stemmer";
import { isNonEmpty } from "../../text";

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
const SERVICE_SECTIONS = new Set(["Контекст", "После прочтения ты сможешь"]);

/** FTS5 search; a malformed query yields no rows. Retries with OR when AND matches nothing. */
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
  } catch {
    // Malformed FTS query fallback: continue cleanly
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
    // Automatic fallback to FTS5 if Vectorize or Workers AI quota is exhausted
  }
  return rows;
}

/** Reciprocal Rank Fusion (RRF) of the two rankings, best first, with sections limited. */
export function fuseRankings(
  ftsRows: SearchBlockRow[],
  vecRows: SearchBlockRow[],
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
      if (SERVICE_SECTIONS.has(row.title) || sections >= MAX_SECTIONS) {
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
