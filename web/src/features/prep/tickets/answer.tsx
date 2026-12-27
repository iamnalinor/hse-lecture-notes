import type { TicketRef } from "#web/domain/schemas.ts";

import { useLabelIndex } from "#web/api/queries.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { TextSkeleton } from "#web/shared/ui/skeleton.tsx";

import { useAnswerBlocks } from "./use-answer-blocks.ts";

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

/** Render the answer, then the content of the referenced blocks. */
export const TicketAnswer = ({ answer, course, prepId, refs, withProofs }: Props) => {
  const labels = useLabelIndex()[course];
  const { blocks, failure, isPending } = useAnswerBlocks({ course, prepId, refs, withProofs });

  if (isPending) {
    return (
      <div className="mt-2">
        <TextSkeleton />
      </div>
    );
  }
  return (
    <div className="mt-2">
      {answer !== "" && (
        <FragmentView course={course} docId={prepId} html={answer} lecture={undefined} />
      )}
      {blocks.map(({ html, ref }) => (
        <FragmentView
          course={course}
          docId={ref.doc}
          html={html}
          key={ref.id}
          lecture={labels?.[ref.id]?.lecture}
          variant="notes"
        />
      ))}
      {failure !== null && (
        <p className="text-body wrap-anywhere text-muted">
          Часть ответа не удалось загрузить: {failure}
        </p>
      )}
    </div>
  );
};
