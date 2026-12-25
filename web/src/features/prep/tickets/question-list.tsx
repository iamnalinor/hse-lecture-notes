import { useQuery } from "@tanstack/react-query";
import { memo, startTransition, useEffect, useMemo, useRef, useState } from "react";

import type { TicketBank, TicketQuestion } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { hasProofs, questionGroups } from "#web/domain/tickets.ts";
import { Reveal } from "#web/shared/reader/reveal.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";

import { FullAnswer, QuestionRow } from "./question.tsx";
import { useReturnToQuestion } from "./use-return-to-question.ts";

type Props = {
  readonly course: string;
  readonly kind: string;
  readonly prepId: string;
  /** Title of the section the list is in: it tells apart the controls of two lists. */
  readonly title: string;
};

type GroupProps = Omit<Props, "kind" | "title"> & {
  readonly firstNumber: number;
  readonly isHidden: boolean;
  readonly listTitle: string;
  readonly proofs: boolean;
  readonly questions: readonly TicketQuestion[];
  readonly title: string;
};

/** The questions of one topic; memoized, because the list grows group by group. */
const Group = memo(
  ({ course, firstNumber, isHidden, listTitle, prepId, proofs, questions, title }: GroupProps) => (
    <section className="mt-7">
      <h4 className="m-0 border-b border-rule pb-1.5 text-subhead font-semibold text-muted">
        <TexText text={title} />
      </h4>
      <ol className="m-0! list-none p-0!">
        {questions.map((question, offset) => {
          const number = String(firstNumber + offset);
          const answer = (
            <FullAnswer course={course} prepId={prepId} proofs={proofs} question={question} />
          );
          return (
            <QuestionRow
              className="font-semibold"
              course={course}
              key={question.id}
              number={number}
              prepId={prepId}
              question={question}
            >
              {isHidden ? (
                <div className="mt-3 flex flex-wrap">
                  <Reveal
                    accessibleName={`Ответ на вопрос ${number} (${listTitle})`}
                    closedLabel="Ответ"
                    lazy
                    openLabel="Ответ"
                  >
                    {answer}
                  </Reveal>
                </div>
              ) : (
                answer
              )}
            </QuestionRow>
          );
        })}
      </ol>
    </section>
  ),
);
Group.displayName = "Group";

const listKey = ({ course, kind, prepId }: Omit<Props, "title">): string =>
  `${course}/${prepId}/${kind}`;

/** How many groups of each list were mounted, so that «Назад» from a lecture draws them at once. */
const mountedGroups = new Map<string, number>();

/** Mounts the groups one after another in transitions: a hundred answers at once would freeze a phone. */
const Groups = ({
  bank,
  isHidden,
  kind,
  title,
  ...rest
}: Props & { readonly bank: TicketBank; readonly isHidden: boolean }) => {
  const groups = useMemo(() => questionGroups(bank, kind), [bank, kind]);
  const list = listKey({ kind, ...rest });
  const [mounted, setMounted] = useState(() => mountedGroups.get(list) ?? 1);
  useEffect(() => {
    mountedGroups.set(list, mounted);
    if (mounted < groups.length) {
      startTransition(() => {
        setMounted(mounted + 1);
      });
    }
  }, [groups.length, list, mounted]);
  return groups
    .slice(0, mounted)
    .map(({ questions, topic }, index) => (
      <Group
        firstNumber={1 + groups.slice(0, index).flatMap((group) => group.questions).length}
        isHidden={isHidden}
        key={questions[0]?.id}
        listTitle={title}
        proofs={hasProofs(bank, kind)}
        questions={questions}
        title={bank.topics[topic] ?? ""}
        {...rest}
      />
    ));
};

const LoadedList = ({ bank, ...props }: Props & { readonly bank: TicketBank }) => {
  const [isHidden, setIsHidden] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useReturnToQuestion(listKey(props), ref);
  const toggle = isHidden ? "Показать ответы" : "Скрыть ответы";
  return (
    // The topics skip their offscreen layout one by one (`prose.css`); skipped whole, the list would be 150 px tall.
    <div className="mt-4 [content-visibility:visible]!" ref={ref}>
      <button
        aria-label={`${toggle}: ${props.title}`}
        className={BUTTON_SECONDARY}
        onClick={() => {
          setIsHidden((value) => !value);
        }}
        type="button"
      >
        {toggle}
      </button>
      <Groups bank={bank} isHidden={isHidden} key={String(isHidden)} {...props} />
    </div>
  );
};

/**
Every question of a theory kind with its answer, to read through and learn. With the answers hidden the
same list is a self-check: each answer opens on its own.
*/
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
