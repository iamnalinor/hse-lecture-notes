import type { TrackedD1 } from "./db";

import { isNonEmpty } from "./text";

/**
SQL and row types of the course content tables the chat reads: `course_blocks` (with its FTS5
mirror `course_blocks_fts`), `course_documents` and `block_references`. The agent tools, quote
validation and the page context all go through here.
*/

/** The columns the search tool reports for a block. */
export type SearchBlockRow = {
  anchor_id: string;
  section_id: null | string;
  id: string;
  course: string;
  doc_kind: string;
  doc_id: string;
  doc_order: number;
  block_kind: string;
  title: string;
  statement_tex: string;
};

export type BlockDetailRow = {
  id: string;
  course: string;
  anchor_id: string;
  doc_kind: string;
  doc_id: string;
  doc_order: number;
  block_kind: string;
  section_id: null | string;
  title: string;
  statement_tex: string;
  proof_tex: string;
};

export type BlockRefRow = {
  id: string;
  course: null | string;
  doc_id: null | string;
  anchor_id: null | string;
  section_id: null | string;
  title: null | string;
  block_kind: null | string;
};

/**
Blocks for a labelled figure or formula, so that a reference to it can be read. The enclosing block has
the same text, so search and `read_document` leave them out (pipeline/search_index/corpus.py).
*/
const LABELLED_PARTS = "('figure', 'equation')";

/** Incoming references shown for a block: the most cited of the blocks that cite it. */
const MAX_INCOMING_REFS = 5;

export type DocumentOutlineRow = {
  doc_kind: string;
  doc_id: string;
  order_index: number;
  title: string;
  date: null | string;
};

export type DocumentRow = DocumentOutlineRow & {
  outline_json: string;
  introduction: string;
};

export type DocumentBlockRow = {
  id: string;
  anchor_id: string;
  block_kind: string;
  section_id: null | string;
  title: string;
  statement_tex: string;
};

/** Safety cap for one document's blocks; checked against the built corpus by `tests/search_index/test_corpus.py`. */
const MAX_DOCUMENT_BLOCKS = 600;

export type PreparationPageRow = {
  course: string;
  doc_id: string;
  title: string;
  date: null | string;
};

/** Optional filters shared by the full-text and vector searches; "all" and "" mean no course filter. */
export type BlockScope = {
  course: string;
  docKind: null | string;
  blockKind: null | string;
};

const SEARCH_COLUMNS =
  "id, anchor_id, section_id, course, doc_kind, doc_id, doc_order, block_kind, title, statement_tex";

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

/** Fast path for a block id typed as the query: the id itself or an anchor in the course. */
export async function findBlockByExactId(
  db: TrackedD1,
  query: string,
  course: string,
  currentDocId: string,
): Promise<null | SearchBlockRow> {
  return await db.first<SearchBlockRow>(
    db
      .prepare(
        `SELECT ${SEARCH_COLUMNS} FROM course_blocks WHERE id = ? OR (course = ? AND anchor_id = ?) ORDER BY (doc_id = ?) DESC, doc_order, block_order, id LIMIT 1`,
      )
      .bind(query, course, query, currentDocId),
  );
}

/**
FTS5 search with corrected BM25 column weights:
columns = (id, course, doc_kind, block_kind [all UNINDEXED], title, statement_tex, proof_tex, lemmas).
The returned function runs the prepared statement for a MATCH query, so the caller can retry
with a broader one.
*/
export function prepareFtsSearch(
  db: TrackedD1,
  scope: BlockScope,
  limit: number,
): (matchQuery: string) => Promise<SearchBlockRow[]> {
  const filters: string[] = ["course_blocks_fts MATCH ?"];
  const binds: unknown[] = [];
  if (isNonEmpty(scope.course) && scope.course !== "all") {
    filters.push("b.course = ?");
    binds.push(scope.course);
  }
  if (isNonEmpty(scope.docKind)) {
    filters.push("b.doc_kind = ?");
    binds.push(scope.docKind);
  }
  if (isNonEmpty(scope.blockKind)) {
    filters.push("b.block_kind = ?");
    binds.push(scope.blockKind);
  } else {
    filters.push(`b.block_kind NOT IN ${LABELLED_PARTS}`);
  }
  binds.push(limit);

  const statement = db.prepare(
    `SELECT b.id, b.anchor_id, b.section_id, b.course, b.doc_kind, b.doc_id, b.doc_order, b.block_kind, b.title, b.statement_tex
           FROM course_blocks_fts
           JOIN course_blocks b ON b.id = course_blocks_fts.id
           WHERE ${filters.join(" AND ")}
           ORDER BY bm25(course_blocks_fts, 0, 0, 0, 0, 10.0, 5.0, 2.0, 4.0)
           LIMIT ?`,
  );
  return async (matchQuery) => {
    const { results } = await db.all<SearchBlockRow>(statement.bind(matchQuery, ...binds));
    return results;
  };
}

/** Fetch the current, confirmed versions of vector candidates in one D1 query. */
export async function findVectorizedBlocksByIds(
  db: TrackedD1,
  ids: string[],
  scope: BlockScope,
): Promise<(SearchBlockRow & { content_hash: string })[]> {
  const placeholders = ids.map(() => "?").join(", ");
  const filters: string[] = [];
  const binds: unknown[] = [...ids];
  if (isNonEmpty(scope.course) && scope.course !== "all") {
    filters.push("course = ?");
    binds.push(scope.course);
  }
  if (isNonEmpty(scope.docKind)) {
    filters.push("doc_kind = ?");
    binds.push(scope.docKind);
  }
  if (isNonEmpty(scope.blockKind)) {
    filters.push("block_kind = ?");
    binds.push(scope.blockKind);
  }
  // Without table statistics D1 picks the course index and reads the whole course. The
  // materialized CTE pins the lookup to the primary key; the filters then apply to a few rows.
  const where = filters.length > 0 ? ` WHERE ${filters.join(" AND ")}` : "";
  const verified = await db.all<SearchBlockRow & { content_hash: string }>(
    db
      .prepare(
        `WITH candidates AS MATERIALIZED (
           SELECT ${SEARCH_COLUMNS}, content_hash
           FROM course_blocks
           WHERE id IN (${placeholders}) AND vectorized = 1
         )
         SELECT * FROM candidates${where}`,
      )
      .bind(...binds),
  );
  return verified.results;
}

/**
The problems of the documents the given blocks come from: those of the same sections first, then
the rest, both in the order of the notes.
*/
export async function listProblemsNearBlocks(
  db: TrackedD1,
  blockIds: readonly string[],
): Promise<SearchBlockRow[]> {
  // CROSS JOIN keeps the few documents outer: blocks are looked up by index, never scanned.
  const problems = await db.all<SearchBlockRow>(
    db
      .prepare(
        `WITH matched AS MATERIALIZED (
           SELECT course, doc_kind, doc_id, section_id FROM course_blocks
           WHERE id IN (${blockIds.map(() => "?").join(", ")})
         ), documents AS MATERIALIZED (
           SELECT DISTINCT course AS c, doc_kind AS k, doc_id AS d FROM matched
         )
         SELECT ${SEARCH_COLUMNS}
         FROM documents CROSS JOIN course_blocks ON course = c AND doc_id = d AND doc_kind = k
         WHERE block_kind = 'problem'
         ORDER BY ((course, doc_kind, doc_id, section_id) IN (
             SELECT course, doc_kind, doc_id, section_id FROM matched
           )) IS TRUE DESC, block_order`,
      )
      .bind(...blockIds),
  );
  return problems.results;
}

/**
Resolves an anchor label (as written in the notes) to a block id. An unanchored block inherits
its section's anchor, so one anchor can name both: the block with content wins over the heading.
*/
export async function findBlockIdByAnchor(
  db: TrackedD1,
  course: string,
  anchorId: string,
  docId: null | string,
  currentDocId: string,
): Promise<null | string> {
  const match = await db.first<{ id: string }>(
    db
      .prepare(`SELECT id FROM course_blocks
          WHERE course = ? AND anchor_id = ? AND (? IS NULL OR doc_id = ?)
          ORDER BY (doc_id = ?) DESC, block_kind = 'section', doc_order, block_order, id LIMIT 1`)
      .bind(course, anchorId, docId, docId, currentDocId),
  );
  return match?.id ?? null;
}

/** 1 batch with 4 independent bounded queries (avoids double JOIN row multiplication!). */
export async function readBlockWithRefs(
  db: TrackedD1,
  id: string,
): Promise<{
  block: BlockDetailRow | undefined;
  outgoing: BlockRefRow[];
  incoming: BlockRefRow[];
  incomingTotal: number;
}> {
  const [blockRes, outRes, inRes, totalRes] = await db.batch([
    db
      .prepare(
        `SELECT id, anchor_id, course, doc_kind, doc_id, doc_order, block_kind, section_id, title, statement_tex, proof_tex
           FROM course_blocks WHERE id = ?`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT r.to_block_id AS id, b.course, b.doc_id, b.anchor_id, b.section_id, b.title, b.block_kind
           FROM block_references r
           LEFT JOIN course_blocks b ON b.id = r.to_block_id
           WHERE r.from_block_id = ?
           LIMIT 12`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT r.from_block_id AS id, b.course, b.doc_id, b.anchor_id, b.section_id, b.title, b.block_kind
           FROM block_references r
           LEFT JOIN course_blocks b ON b.id = r.from_block_id
           WHERE r.to_block_id = ?
           ORDER BY (SELECT count(*) FROM block_references c WHERE c.to_block_id = r.from_block_id) DESC,
             b.doc_order, b.block_order
           LIMIT ?`,
      )
      .bind(id, MAX_INCOMING_REFS),
    db.prepare("SELECT count(*) AS n FROM block_references WHERE to_block_id = ?").bind(id),
  ]);
  return {
    block: blockRes?.results[0] as BlockDetailRow | undefined,
    outgoing: (outRes?.results ?? []) as unknown as BlockRefRow[],
    incoming: (inRes?.results ?? []) as unknown as BlockRefRow[],
    incomingTotal: (totalRes?.results[0] as undefined | { n?: number })?.n ?? 0,
  };
}

type QuotedBlockRow = {
  course: string;
  doc_id: string;
  title: string;
  statement_tex: string;
  proof_tex: string;
};

/** A single block's text for checking a quote; matches by anchor or id inside the document. */
export async function findBlockTextForQuote(
  db: TrackedD1,
  course: string,
  docId: string,
  blockId: string,
): Promise<null | QuotedBlockRow> {
  return await db.first<QuotedBlockRow>(
    db
      .prepare(
        "SELECT course, doc_id, title, statement_tex, proof_tex FROM course_blocks WHERE course = ? AND doc_id = ? AND (anchor_id = ? OR id = ?) LIMIT 1",
      )
      .bind(course, docId, blockId, blockId),
  );
}

/** Bounded block read (`MAX_DOCUMENT_BLOCKS`) of a document, optionally limited to some sections. */
export async function listDocumentBlocks(
  db: TrackedD1,
  course: string,
  docId: string,
  section: null | { id: string; sectionIds: string[] },
): Promise<DocumentBlockRow[]> {
  const blocks =
    section === null
      ? await db.all<DocumentBlockRow>(
          db
            .prepare(
              `SELECT id, anchor_id, block_kind, section_id, title, statement_tex
               FROM course_blocks
               WHERE course = ? AND doc_id = ? AND block_kind NOT IN ${LABELLED_PARTS}
               ORDER BY block_order
               LIMIT ?`,
            )
            .bind(course, docId, MAX_DOCUMENT_BLOCKS),
        )
      : await db.all<DocumentBlockRow>(
          db
            .prepare(
              `SELECT id, anchor_id, block_kind, section_id, title, statement_tex
               FROM course_blocks
               WHERE course = ? AND doc_id = ? AND (section_id IN (SELECT value FROM json_each(?)) OR id = ?)
                 AND block_kind NOT IN ${LABELLED_PARTS}
               ORDER BY block_order
               LIMIT ?`,
            )
            .bind(
              course,
              docId,
              JSON.stringify(section.sectionIds),
              section.id,
              MAX_DOCUMENT_BLOCKS,
            ),
        );
  return blocks.results;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

/** The whole course outline for the system prompt. */
export async function listCourseDocuments(
  db: TrackedD1,
  course: string,
): Promise<DocumentOutlineRow[]> {
  const res = await db.all<DocumentOutlineRow>(
    db
      .prepare(
        "SELECT doc_kind, doc_id, order_index, title, date FROM course_documents WHERE course = ? ORDER BY doc_kind, order_index",
      )
      .bind(course),
  );
  return res.results;
}

/** Compact course outline for the read tool (bounded LIMIT 60), never the whole course body. */
export async function listCourseDocumentsCompact(
  db: TrackedD1,
  course: string,
): Promise<DocumentOutlineRow[]> {
  const res = await db.all<DocumentOutlineRow>(
    db
      .prepare(
        "SELECT doc_kind, doc_id, order_index, title, date FROM course_documents WHERE course = ? ORDER BY doc_kind, order_index LIMIT 60",
      )
      .bind(course),
  );
  return res.results;
}

// Resolve ids shared by multiple document kinds in the same order as the course outline.
export async function readDocumentWithIntro(
  db: TrackedD1,
  course: string,
  docId: string,
): Promise<DocumentRow | null> {
  return await db.first<DocumentRow>(
    db
      .prepare(
        "SELECT doc_kind, doc_id, order_index, title, date, substr(body_tex, 1, 800) AS introduction, outline_json FROM course_documents WHERE course = ? AND doc_id = ? ORDER BY doc_kind LIMIT 1",
      )
      .bind(course, docId),
  );
}

export async function readDocumentBody(
  db: TrackedD1,
  course: string,
  docId: string,
): Promise<null | { body_tex: string }> {
  return await db.first<{ body_tex: string }>(
    db
      .prepare(
        "SELECT body_tex FROM course_documents WHERE course = ? AND doc_id = ? ORDER BY doc_kind LIMIT 1",
      )
      .bind(course, docId),
  );
}

/** Preparation pages (`doc_kind = 'prep'`) of one course or, for ''/'all', of every course. */
export async function listPreparationPages(
  db: TrackedD1,
  course: string,
): Promise<PreparationPageRow[]> {
  const rows = await db.all<PreparationPageRow>(
    db
      .prepare(`SELECT course, doc_id, title, date FROM course_documents
      WHERE doc_kind = 'prep' AND (? IN ('', 'all') OR course = ?)
      ORDER BY date, course, doc_id`)
      .bind(course, course),
  );
  return rows.results;
}

/** The course (and, when given, the document) exists in the synced materials. */
export async function doesCourseContextExist(
  db: TrackedD1,
  course: string,
  docId: string,
): Promise<boolean> {
  const statement =
    docId === ""
      ? db.prepare("SELECT 1 FROM course_documents WHERE course = ? LIMIT 1").bind(course)
      : db
          .prepare("SELECT 1 FROM course_documents WHERE course = ? AND doc_id = ? LIMIT 1")
          .bind(course, docId);
  return Boolean(await db.first(statement));
}
