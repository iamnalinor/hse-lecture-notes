import { useQuery } from "@tanstack/react-query";
import { memo, useMemo, useRef } from "react";

import type { TicketBank, TicketQuestion } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { plainParagraphs } from "#web/domain/plain-text.ts";
import { hasProofs, officialLists } from "#web/domain/tickets.ts";
import { QuestionsSkeleton } from "#web/shared/ui/skeleton.tsx";

import { FullAnswer, QUESTION_NUMBER, QUESTION_ROW, QuestionRow } from "./question.tsx";
import { useDrawnRows } from "./use-drawn-rows.ts";
import { useReturnToQuestion } from "./use-return-to-question.ts";

type Props = {
  readonly course: string;
  readonly kind: string;
  readonly prepId: string;
};

type RowProps = Omit<Props, "kind"> & {
  /** Its height as plain text, once it is typeset. */
  readonly height: number | undefined;
  readonly isTypeset: boolean;
  readonly number: number;
  readonly proofs: boolean;
  readonly question: TicketQuestion;
  readonly row: number;
  readonly watch: (row: HTMLElement | null) => (() => void) | undefined;
};

/** These rows are typeset at once: they are on the first screen when the tab opens. */
const FIRST_ROWS = 3;

const PlainText = ({ html }: { readonly html: string }) =>
  plainParagraphs(html).map((text, index) => (
    // eslint-disable-next-line @eslint-react/no-array-index-key -- paragraphs of a fixed text
    <p className="whitespace-pre-line" key={index}>
      <span className="rounded-sm bg-wash box-decoration-clone text-transparent">{text}</span>
    </p>
  ));

/** Memoized, because the list renders again whenever some rows are typeset. */
const Row = memo(
  ({ course, height, isTypeset, number, prepId, proofs, question, row, watch }: RowProps) =>
    isTypeset ? (
      <QuestionRow
        className="font-semibold"
        course={course}
        height={height}
        number={String(number)}
        prepId={prepId}
        question={question}
      >
        <FullAnswer course={course} prepId={prepId} proofs={proofs} question={question} />
      </QuestionRow>
    ) : (
      <li className={QUESTION_ROW} data-question={question.id} data-row={row} ref={watch}>
        <span className={QUESTION_NUMBER}>{number}.</span>
        <div className="prose-notes">
          <PlainText html={question.text} />
          <PlainText html={question.solution === "" ? question.answer : question.solution} />
        </div>
      </li>
    ),
);
Row.displayName = "Row";

const rowsOf = (bank: TicketBank, kind: string) => {
  const lists = officialLists(bank, kind);
  return lists.map(({ questions, title }, index) => ({
    firstRow: lists.slice(0, index).reduce((sum, list) => sum + list.questions.length, 0),
    questions,
    title,
  }));
};

const LoadedList = ({ bank, course, kind, prepId }: Props & { readonly bank: TicketBank }) => {
  const lists = useMemo(() => rowsOf(bank, kind), [bank, kind]);
  const isProofs = hasProofs(bank, kind);
  const { drawn, isPrinted, watch } = useDrawnRows();
  const ref = useRef<HTMLDivElement>(null);
  useReturnToQuestion(`${course}/${prepId}/${kind}`, ref);
  return (
    // The rows skip their offscreen layout one by one; skipped whole, the list would be 150 px tall.
    <div className="[content-visibility:visible]!" ref={ref}>
      {lists.map(({ firstRow, questions, title }) => (
        <div key={firstRow}>
          {title !== "" && (
            <h4 className="mt-9 mb-0 border-b border-rule pb-1.5 text-subhead font-semibold text-muted">
              {title}
            </h4>
          )}
          <ol className="m-0! list-none p-0!">
            {questions.map((question, index) => (
              <Row
                course={course}
                height={drawn.get(firstRow + index)}
                isTypeset={
                  isPrinted || firstRow + index < FIRST_ROWS || drawn.has(firstRow + index)
                }
                key={question.id}
                number={index + 1}
                prepId={prepId}
                proofs={isProofs}
                question={question}
                row={firstRow + index}
                watch={watch}
              />
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
};

/** Every question of a theory kind with its answer, in the order and with the numbers of the official list. */
export const QuestionList = (props: Props) => {
  const { data: bank, isError } = useQuery(ticketBankQuery(props.course, props.prepId));
  if (bank !== undefined) {
    return <LoadedList bank={bank} {...props} />;
  }
  return isError ? (
    <p className="text-body text-muted">Не удалось загрузить вопросы.</p>
  ) : (
    <QuestionsSkeleton />
  );
};
