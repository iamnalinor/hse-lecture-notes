import type { ReactNode, Ref } from "react";

import { Link } from "react-router";

import type { TicketQuestion as Question } from "#web/domain/schemas.ts";

import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { Reveal } from "#web/shared/reader/reveal.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";
import { fadeOnce } from "#web/shared/ui/fade-once.ts";
import { useHasChanged } from "#web/shared/ui/use-has-changed.ts";

import { TicketAnswer } from "./answer.tsx";
import { isSpoilerOpen, rememberSpoiler } from "./open-spoilers.ts";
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

type SpoilersProps = Omit<Props, "onSwap" | "topicTitle">;

export const QUESTION_ROW =
  "my-0! grid grid-cols-[2rem_minmax(0,1fr)] gap-x-1 border-t border-rule py-4 first:border-t-0";
export const QUESTION_NUMBER = "pt-px text-body font-semibold text-muted tabular-nums";

/** The numbered question itself; under it a ticket has spoilers, a list has the answer. */
export const QuestionRow = ({
  children,
  className = "",
  course,
  rowRef,
  number,
  prepId,
  question,
}: Pick<Props, "course" | "number" | "prepId" | "question"> & {
  readonly children: ReactNode;
  /** Classes of the question text. */
  readonly className?: string;
  readonly rowRef?: Ref<HTMLLIElement> | undefined;
}) => {
  const isSwapped = useHasChanged(question.id);
  return (
    <li className={QUESTION_ROW} data-question={question.id} ref={rowRef}>
      <span className={QUESTION_NUMBER}>{number}.</span>
      <div>
        <div
          className={`[&_.prose-notes>p:first-child]:mt-0 [&_.prose-notes>p:last-child]:mb-0 ${className}`}
          key={question.id}
          {...fadeOnce(isSwapped)}
        >
          <FragmentView course={course} docId={prepId} html={question.text} lecture={undefined} />
        </div>
        {children}
      </div>
    </li>
  );
};

/** The one answer of a theory question: its own text or the blocks of the lectures. */
export const FullAnswer = ({ course, prepId, proofs, question }: Omit<SpoilersProps, "number">) =>
  question.solution === "" ? (
    <TicketAnswer
      answer={question.answer}
      course={course}
      prepId={prepId}
      refs={question.refs}
      withProofs={proofs}
    />
  ) : (
    <div className="mt-2">
      <FragmentView course={course} docId={prepId} html={question.solution} lecture={undefined} />
    </div>
  );

/** A problem has a short result to check yourself and then a walkthrough. */
const isProblem = (question: Question): boolean =>
  question.answer !== "" && question.solution !== "";

/** Theory has one answer; a problem has two spoilers: check yourself first, then see how it is done. */
const Spoilers = ({ course, number, prepId, proofs, question }: SpoilersProps) => (
  <>
    <Reveal
      accessibleName={`Ответ на вопрос ${number}`}
      closedLabel="Ответ"
      defaultOpen={isSpoilerOpen(question, "answer")}
      lazy
      onToggle={(isOpen) => {
        rememberSpoiler(question, "answer", isOpen);
      }}
      openLabel="Ответ"
    >
      {isProblem(question) ? (
        <div className="mt-2">
          <FragmentView course={course} docId={prepId} html={question.answer} lecture={undefined} />
        </div>
      ) : (
        <FullAnswer course={course} prepId={prepId} proofs={proofs} question={question} />
      )}
    </Reveal>
    {isProblem(question) && (
      <Reveal
        accessibleName={`Разбор вопроса ${number}`}
        closedLabel="Разбор"
        defaultOpen={isSpoilerOpen(question, "solution")}
        lazy
        onToggle={(isOpen) => {
          rememberSpoiler(question, "solution", isOpen);
        }}
        openLabel="Разбор"
      >
        {/* The rule parts it from an answer opened above. */}
        <div className="mt-2 border-t border-rule pt-4">
          <TicketSolution course={course} prepId={prepId} question={question} />
        </div>
      </Reveal>
    )}
  </>
);

export const TicketQuestion = ({ onSwap, topicTitle, ...rest }: Props) => {
  const { course, number, prepId, question } = rest;
  const swapLabel = isProblem(question) ? "Заменить задачу" : "Заменить вопрос";
  return (
    <QuestionRow course={course} number={number} prepId={prepId} question={question}>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Another question starts with its answers closed. */}
        <Spoilers key={`${question.id}-spoilers`} {...rest} />
        {onSwap !== undefined && (
          <button
            aria-label={`${swapLabel}: номер ${number}`}
            className="min-h-9 cursor-pointer text-footnote text-muted hover:text-ink"
            onClick={onSwap}
            type="button"
          >
            {swapLabel}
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
    </QuestionRow>
  );
};
