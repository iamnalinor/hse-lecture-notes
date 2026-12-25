import { Link } from "react-router";

import type { TicketQuestion as Question } from "#web/domain/schemas.ts";

import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { Reveal } from "#web/shared/reader/reveal.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";

import { TicketAnswer } from "./answer.tsx";
import { TicketSolution } from "./solution.tsx";

type Props = {
  readonly course: string;
  /** «3» or, in a joint task, «1а». */
  readonly number: string;
  /** Swaps the question for a similar one; absent when the bank has no other. */
  readonly onSwap: (() => void) | undefined;
  readonly prepId: string;
  /** The question's ticket part wants proofs in the answer. */
  readonly proofs: boolean;
  readonly question: Question;
  /** Title of the page section to link to (`sec:<prep>:<topic>`), when topics are sections. */
  readonly topicTitle: string | undefined;
};

/** A question with its own walkthrough has two spoilers: check yourself first, then see how it is done. */
const Spoilers = ({
  course,
  number,
  prepId,
  proofs,
  question,
}: Omit<Props, "onSwap" | "topicTitle">) => {
  const hasSolution = question.solution !== "";
  return (
    <>
      <Reveal
        accessibleName={`Ответ на вопрос ${number}`}
        closedLabel="Ответ"
        lazy
        openLabel="Ответ"
      >
        <TicketAnswer
          answer={question.answer}
          course={course}
          note={question.note}
          prepId={prepId}
          refs={hasSolution ? [] : question.refs}
          withProofs={proofs}
        />
      </Reveal>
      {hasSolution && (
        <Reveal
          accessibleName={`Разбор вопроса ${number}`}
          closedLabel="Разбор"
          lazy
          openLabel="Разбор"
        >
          <TicketSolution course={course} prepId={prepId} question={question} />
        </Reveal>
      )}
    </>
  );
};

export const TicketQuestion = ({ onSwap, topicTitle, ...rest }: Props) => {
  const { course, number, prepId, question } = rest;
  return (
    <li className="my-0! grid grid-cols-[2rem_minmax(0,1fr)] gap-x-1 border-t border-rule py-4 first:border-t-0">
      <span className="pt-px text-body font-bold text-muted tabular-nums">{number}.</span>
      <div>
        <div
          className="[&_.prose-notes>p:first-child]:mt-0 [&_.prose-notes>p:last-child]:mb-0"
          key={question.id}
        >
          <FragmentView course={course} docId={prepId} html={question.text} lecture={undefined} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Another question starts with its answers closed. */}
          <Spoilers key={`${question.id}-spoilers`} {...rest} />
          {onSwap !== undefined && (
            <button
              aria-label={`Другая похожая задача вместо вопроса ${number}`}
              className="min-h-9 cursor-pointer text-footnote text-muted hover:text-ink"
              onClick={onSwap}
              type="button"
            >
              Другая похожая
            </button>
          )}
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
};
