import type { Label, TicketQuestion, TicketRef } from "#web/domain/schemas.ts";

import { useLabelIndex } from "#web/api/queries.ts";
import { labelHeading } from "#web/domain/text.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";

import { SourceLink } from "./source-link.tsx";

type Props = {
  readonly course: string;
  readonly prepId: string;
  readonly question: TicketQuestion;
};

/** The walkthrough of a problem; the theory behind it is linked under the text, not repeated in full. */
export const TicketSolution = ({ course, prepId, question }: Props) => {
  const labels = useLabelIndex()[course];
  const theory = question.refs
    .map((ref) => ({ label: labels?.[ref.id], ref }))
    .filter((item): item is { label: Label; ref: TicketRef } => item.label !== undefined);
  return (
    // The rule parts it from an answer opened above.
    <div className="mt-2 border-t border-rule pt-4">
      <FragmentView course={course} docId={prepId} html={question.solution} lecture={undefined} />
      {theory.length > 0 && (
        <div className="mb-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-footnote text-muted">В лекциях:</span>
          {theory.map(({ label, ref }) => (
            <SourceLink
              blockRef={ref}
              course={course}
              key={ref.id}
              lecture={label.lecture}
              name={<TexText text={labelHeading(label)} />}
              prepId={prepId}
            />
          ))}
        </div>
      )}
    </div>
  );
};
