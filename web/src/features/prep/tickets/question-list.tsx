import { useQuery } from "@tanstack/react-query";
import { memo, startTransition, useEffect, useMemo, useState } from "react";

import type { TicketBank, TicketQuestion } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { hasProofs, questionGroups } from "#web/domain/tickets.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { Reveal } from "#web/shared/reader/reveal.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";

import { FullAnswer } from "./question.tsx";

type Props = { readonly course: string; readonly kind: string; readonly prepId: string };

type GroupProps = Omit<Props, "kind"> & {
  readonly firstNumber: number;
  readonly isHidden: boolean;
  readonly proofs: boolean;
  readonly questions: readonly TicketQuestion[];
  readonly title: string;
};

/** The questions of one topic; memoized, because the list grows group by group. */
const Group = memo(
  ({ course, firstNumber, isHidden, prepId, proofs, questions, title }: GroupProps) => (
    <section className="mt-7">
      <h3 className="m-0 border-b border-rule pb-1.5 text-subhead font-semibold text-muted">
        <TexText text={title} />
      </h3>
      <ol className="m-0! list-none p-0!">
        {questions.map((question, offset) => {
          const number = String(firstNumber + offset);
          const answer = (
            <FullAnswer course={course} prepId={prepId} proofs={proofs} question={question} />
          );
          return (
            <li
              className="my-0! grid grid-cols-[2rem_minmax(0,1fr)] gap-x-1 border-t border-rule py-4 first:border-t-0"
              key={question.id}
            >
              <span className="pt-px text-body font-bold text-muted tabular-nums">{number}.</span>
              <div>
                <div className="font-semibold [&_.prose-notes>p:first-child]:mt-0 [&_.prose-notes>p:last-child]:mb-0">
                  <FragmentView
                    course={course}
                    docId={prepId}
                    html={question.text}
                    lecture={undefined}
                  />
                </div>
                {isHidden ? (
                  <div className="mt-3 flex flex-wrap">
                    <Reveal
                      accessibleName={`Ответ на вопрос ${number}`}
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
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  ),
);
Group.displayName = "Group";

/** Mounts the groups one after another in transitions: a hundred answers at once would freeze a phone. */
const Groups = ({
  bank,
  isHidden,
  kind,
  ...rest
}: Props & { readonly bank: TicketBank; readonly isHidden: boolean }) => {
  const groups = useMemo(() => questionGroups(bank, kind), [bank, kind]);
  const [mounted, setMounted] = useState(1);
  useEffect(() => {
    if (mounted < groups.length) {
      startTransition(() => {
        setMounted(mounted + 1);
      });
    }
  }, [groups.length, mounted]);
  return groups
    .slice(0, mounted)
    .map(({ questions, topic }, index) => (
      <Group
        firstNumber={1 + groups.slice(0, index).flatMap((group) => group.questions).length}
        isHidden={isHidden}
        key={questions[0]?.id}
        proofs={hasProofs(bank, kind)}
        questions={questions}
        title={bank.topics[topic] ?? ""}
        {...rest}
      />
    ));
};

/**
Every question of a theory kind with its answer, to read through and learn. With the answers hidden the
same list is a self-check: each answer opens on its own.
*/
export const QuestionList = (props: Props) => {
  const { data: bank, isError } = useQuery(ticketBankQuery(props.course, props.prepId));
  const [isHidden, setIsHidden] = useState(false);
  if (bank === undefined) {
    return (
      <p className="text-body text-muted">
        {isError ? "Не удалось загрузить вопросы." : "Загрузка вопросов…"}
      </p>
    );
  }
  return (
    <div className="mt-4">
      <button
        className={BUTTON_SECONDARY}
        onClick={() => {
          setIsHidden((value) => !value);
        }}
        type="button"
      >
        {isHidden ? "Показать ответы" : "Скрыть ответы"}
      </button>
      <Groups bank={bank} isHidden={isHidden} key={String(isHidden)} {...props} />
    </div>
  );
};
