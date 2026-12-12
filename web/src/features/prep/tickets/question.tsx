import { Link } from "react-router";

import type { TicketQuestion as Question } from "#web/domain/schemas.ts";

import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { Reveal } from "#web/shared/reader/reveal.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";

import { TicketAnswer } from "./answer.tsx";

type Props = {
  readonly course: string;
  readonly number: number;
  readonly prepId: string;
  /** The question's ticket part wants proofs in the answer. */
  readonly proofs: boolean;
  readonly question: Question;
  /** Title of the page section the question belongs to (`sec:<prep>:<topic>`). */
  readonly topicTitle: string | undefined;
};

export const TicketQuestion = ({ course, number, prepId, proofs, question, topicTitle }: Props) => (
  <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-1 border-t border-rule py-4 first:border-t-0">
    <span className="pt-px text-body font-bold text-muted tabular-nums">{number}.</span>
    <div>
      <div className="[&_.prose-notes>p]:my-0">
        <FragmentView course={course} docId={prepId} html={question.text} lecture={undefined} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4">
        <Reveal
          accessibleName={`Ответ на вопрос ${String(number)}`}
          closedLabel="Ответ"
          lazy
          openLabel="Ответ"
        >
          <TicketAnswer
            answer={question.answer}
            course={course}
            prepId={prepId}
            refs={question.refs}
            withProofs={proofs}
          />
        </Reveal>
        {topicTitle !== undefined && (
          <Link
            className="py-1.5 text-footnote text-muted hover:text-ink"
            to={{ hash: `#sec:${prepId}:${question.topic}` }}
          >
            {/* Text underlines skip KaTeX's inline-block boxes. */}
            <span className="border-b border-muted/50 box-decoration-clone pb-0.5">
              К разделу «<TexText text={topicTitle} />»
            </span>
          </Link>
        )}
      </div>
    </div>
  </li>
);
