import { useQueries } from "@tanstack/react-query";

import type { TicketRef } from "#web/domain/schemas.ts";

import { fragmentQuery } from "#web/api/queries.ts";
import { refsWithProof } from "#web/domain/tickets.ts";
import { extractAnswerPart } from "#web/shared/reader/references/extract-preview.ts";

type Answer = {
  readonly course: string;
  /** The page the question is on. */
  readonly prepId: string;
  readonly refs: readonly TicketRef[];
  /** Show the proofs that follow the referenced statements (ticket parts with `proofs: true`). */
  readonly withProofs: boolean;
};

/**
The content of the blocks that answer a question, cut from their lectures; a block that could not be loaded is
left out. A lecture proof is omitted when the prep page provides its own outline (`refsWithProof`).
*/
export const useAnswerBlocks = ({ course, prepId, refs, withProofs }: Answer) => {
  const proved = refsWithProof(refs, prepId);
  // One query per document: several blocks often come from the same lecture.
  const documents = useQueries({
    queries: [...new Set(refs.map((ref) => ref.doc))].map((doc) => ({
      ...fragmentQuery(course, doc),
      select: (fragment: string) =>
        refs
          .filter((ref) => ref.doc === doc)
          .map((ref) => ({
            html: extractAnswerPart(fragment, ref.id, withProofs && proved.has(ref.id)),
            ref,
          })),
      throwOnError: false,
    })),
  });
  const extracted = documents.flatMap((document) => document.data ?? []);
  return {
    blocks: refs
      .map((ref) => ({ html: extracted.find((item) => item.ref.id === ref.id)?.html, ref }))
      .filter((item): item is { html: string; ref: TicketRef } => item.html !== undefined),
    isPending: documents.some((document) => document.isPending),
  };
};
