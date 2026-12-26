import { useQueries } from "@tanstack/react-query";

import type { TicketRef } from "#web/domain/schemas.ts";

import { fragmentQuery, useLabelIndex } from "#web/api/queries.ts";
import { refsWithProof } from "#web/domain/tickets.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { extractAnswerPart } from "#web/shared/reader/references/extract-preview.ts";
import { TextSkeleton } from "#web/shared/ui/skeleton.tsx";

type Props = {
  /** Own short answer (HTML), empty when the blocks say it all. */
  readonly answer: string;
  readonly course: string;
  /** The page the question is on. */
  readonly prepId: string;
  readonly refs: readonly TicketRef[];
  /** Show the proofs that follow the referenced statements (ticket parts with `proofs: true`). */
  readonly withProofs: boolean;
};

/** Render the answer, then the content of the referenced blocks.
Omit a lecture proof when the prep page provides its own outline in `refsWithProof`. */
export const TicketAnswer = ({ answer, course, prepId, refs, withProofs }: Props) => {
  const labels = useLabelIndex()[course];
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
    })),
  });

  if (documents.some((document) => document.isPending)) {
    return (
      <div className="mt-2">
        <TextSkeleton />
      </div>
    );
  }
  const extracted = documents.flatMap((document) => document.data ?? []);
  const found = refs
    .map((ref) => ({ html: extracted.find((item) => item.ref.id === ref.id)?.html, ref }))
    .filter((item): item is { html: string; ref: TicketRef } => item.html !== undefined);
  return (
    <div className="mt-2">
      {answer !== "" && (
        <FragmentView course={course} docId={prepId} html={answer} lecture={undefined} />
      )}
      {found.map(({ html, ref }) => (
        <FragmentView
          course={course}
          docId={ref.doc}
          html={html}
          key={ref.id}
          lecture={labels?.[ref.id]?.lecture}
          variant="notes"
        />
      ))}
      {found.length < refs.length && (
        <p className="text-body text-muted">Часть ответа не удалось загрузить.</p>
      )}
    </div>
  );
};
