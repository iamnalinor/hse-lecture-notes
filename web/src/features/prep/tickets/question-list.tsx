import { useQuery } from "@tanstack/react-query";
import { memo, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { NavigationType, useNavigationType } from "react-router";

import type { TicketBank, TicketQuestion } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { hasProofs, officialLists } from "#web/domain/tickets.ts";

import { FullAnswer, QuestionRow } from "./question.tsx";
import { useReturnToQuestion } from "./use-return-to-question.ts";

type Props = {
  readonly course: string;
  readonly kind: string;
  readonly prepId: string;
};

type ChunkProps = Omit<Props, "kind"> & {
  readonly firstNumber: number;
  readonly proofs: boolean;
  readonly questions: readonly TicketQuestion[];
  /** Title of the official list that starts here. */
  readonly title: string;
};

/** A few questions in a row: the unit that is mounted at once and skips its offscreen layout (`prose.css`). */
const CHUNK = 6;

const chunksOf = (bank: TicketBank, kind: string) =>
  officialLists(bank, kind).flatMap(({ questions, title }, list) =>
    Array.from({ length: Math.ceil(questions.length / CHUNK) }, (_, index) => ({
      firstNumber: index * CHUNK + 1,
      key: `${String(list)}-${String(index)}`,
      questions: questions.slice(index * CHUNK, (index + 1) * CHUNK),
      title: index === 0 ? title : "",
    })),
  );

/** Memoized, because the list grows chunk by chunk. */
const Chunk = memo(({ course, firstNumber, prepId, proofs, questions, title }: ChunkProps) => (
  <section>
    {title !== "" && (
      <h4 className="mt-9 mb-0 border-b border-rule pb-1.5 text-subhead font-semibold text-muted">
        {title}
      </h4>
    )}
    <ol
      className={`m-0! list-none p-0! ${firstNumber === 1 ? "" : "border-t border-rule"}`}
      start={firstNumber}
    >
      {questions.map((question, offset) => (
        <QuestionRow
          className="font-semibold"
          course={course}
          key={question.id}
          number={String(firstNumber + offset)}
          prepId={prepId}
          question={question}
        >
          <FullAnswer course={course} prepId={prepId} proofs={proofs} question={question} />
        </QuestionRow>
      ))}
    </ol>
  </section>
));
Chunk.displayName = "Chunk";

/** How many chunks of each list were mounted, so that «Назад» from a lecture draws them at once. */
const mountedChunks = new Map<string, number>();

/** Mounts the chunks one after another in transitions: a hundred answers at once would freeze a phone. */
const LoadedList = ({ bank, course, kind, prepId }: Props & { readonly bank: TicketBank }) => {
  const chunks = useMemo(() => chunksOf(bank, kind), [bank, kind]);
  const list = `${course}/${prepId}/${kind}`;
  const isTraversal = useNavigationType() === NavigationType.Pop;
  const [mounted, setMounted] = useState(() => (isTraversal ? mountedChunks.get(list) : 1) ?? 1);
  useEffect(() => {
    mountedChunks.set(list, mounted);
    if (mounted < chunks.length) {
      startTransition(() => {
        setMounted(mounted + 1);
      });
    }
  }, [chunks.length, list, mounted]);
  const ref = useRef<HTMLDivElement>(null);
  useReturnToQuestion(list, ref);
  return (
    // The chunks skip their offscreen layout one by one; skipped whole, the list would be 150 px tall.
    <div className="[content-visibility:visible]!" ref={ref}>
      {chunks.slice(0, mounted).map(({ key, ...chunk }) => (
        <Chunk
          course={course}
          key={key}
          prepId={prepId}
          proofs={hasProofs(bank, kind)}
          {...chunk}
        />
      ))}
    </div>
  );
};

/** Every question of a theory kind with its answer, in the order and with the numbers of the official list. */
export const QuestionList = (props: Props) => {
  const { data: bank, isError } = useQuery(ticketBankQuery(props.course, props.prepId));
  return bank === undefined ? (
    <p className="text-body text-muted">
      {isError ? "Не удалось загрузить вопросы." : "Загрузка вопросов…"}
    </p>
  ) : (
    <LoadedList bank={bank} {...props} />
  );
};
