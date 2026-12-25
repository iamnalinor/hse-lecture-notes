import { useQueries } from "@tanstack/react-query";

import type { TicketRef } from "#web/domain/schemas.ts";

import { fragmentQuery, useLabelIndex } from "#web/api/queries.ts";
import { refsWithProof } from "#web/domain/tickets.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import {
  type AnswerPart,
  extractAnswerPart,
} from "#web/shared/reader/references/extract-preview.ts";

import { SourceLink } from "./source-link.tsx";

type Props = {
  /** Own short answer (HTML), empty when the blocks say it all. */
  readonly answer: string;
  readonly course: string;
  /** Comment to the blocks (HTML), empty when there is none. */
  readonly note: string;
  /** The page the generator is on: its own blocks are linked by anchor. */
  readonly prepId: string;
  readonly refs: readonly TicketRef[];
  /** Show the proofs that follow the referenced statements (ticket parts with `proofs: true`). */
  readonly withProofs: boolean;
};

/** Render the answer, the referenced blocks and the note to them, and link to their sources below.
Omit a lecture proof when the prep page provides its own outline in `refsWithProof`. */
export const TicketAnswer = ({ answer, course, note, prepId, refs, withProofs }: Props) => {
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
            part: extractAnswerPart(fragment, ref.id, withProofs && proved.has(ref.id)),
            ref,
          })),
    })),
  });

  if (documents.some((document) => document.isPending)) {
    return <p className="mt-2 text-body text-muted">Загрузка…</p>;
  }
  const extracted = documents.flatMap((document) => document.data ?? []);
  const found = refs
    .map((ref) => ({ part: extracted.find((item) => item.ref.id === ref.id)?.part, ref }))
    .filter((item): item is { part: AnswerPart; ref: TicketRef } => item.part !== undefined);
  return (
    <div className="mt-2">
      {answer !== "" && (
        <FragmentView course={course} docId={prepId} html={answer} lecture={undefined} />
      )}
      {found.map(({ part, ref }) => (
        <FragmentView
          course={course}
          docId={ref.doc}
          html={part.html}
          key={ref.id}
          lecture={labels?.[ref.id]?.lecture}
          variant="notes"
        />
      ))}
      {note !== "" && (
        <FragmentView course={course} docId={prepId} html={note} lecture={undefined} />
      )}
      {found.length < refs.length && (
        <p className="text-body text-muted">Часть ответа не удалось загрузить.</p>
      )}
      {found.length > 0 && (
        <p className="mb-5 flex flex-wrap gap-x-4 gap-y-1">
          {found.map(({ part, ref }) => (
            <SourceLink
              blockRef={ref}
              course={course}
              key={ref.id}
              lecture={labels?.[ref.id]?.lecture}
              name={part.name}
              prepId={prepId}
            />
          ))}
        </p>
      )}
    </div>
  );
};
