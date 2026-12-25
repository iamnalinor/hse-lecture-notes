import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import type { TicketQuestion as Question, TicketBank } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { hasVariants } from "#web/domain/preps.ts";
import { plural } from "#web/domain/text.ts";
import {
  bankTopics,
  drawTicket,
  nextSimilar,
  questionNumbers,
  swapQuestion,
  type TicketPart,
} from "#web/domain/tickets.ts";
import { BUTTON_PRIMARY } from "#web/shared/ui/button.ts";

import { TicketQuestion } from "./question.tsx";
import { TopicFilter } from "./topic-filter.tsx";
import { useChosenTopics } from "./use-chosen-topics.ts";

type Props = { readonly course: string; readonly prepId: string };

/**
The ticket on screen. `serial` numbers the drawn tickets and remounts the questions, so every new ticket
starts with answers closed.
*/
type Shown = {
  /** Read out for screen readers. */
  readonly announcement: string;
  readonly parts: readonly TicketPart[];
  readonly serial: number;
  readonly title: string;
};

const announce = ({ parts, title }: Pick<Shown, "parts" | "title">): string => {
  const count = parts.flatMap((part) => part.questions).length;
  return `${title}: ${String(count)} ${plural(count, ["вопрос", "вопроса", "вопросов"])}`;
};

/** Brings a freshly drawn ticket into view and moves focus to its heading (instant under `prefers-reduced-motion`). */
const useRevealOnDraw = (serial: number) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = headingRef.current;
    if (element === null) {
      return;
    }
    const isReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ behavior: isReduced ? "instant" : "smooth", block: "start" });
  }, [serial]);
  return headingRef;
};

const Ticket = ({
  bank,
  course,
  onSwap,
  prepId,
  shown,
}: Props & {
  readonly bank: TicketBank;
  readonly onSwap: (question: Question, number: string) => void;
  readonly shown: Shown;
}) => {
  const headingRef = useRevealOnDraw(shown.serial);
  const numbers = questionNumbers(shown.parts);
  return (
    <div className="mt-5">
      <h3 className="m-0 mb-3 text-title3 font-bold outline-none" ref={headingRef} tabIndex={-1}>
        {shown.title}
      </h3>
      {shown.parts.map((part, index) => (
        <section className="mt-4 first:mt-0" key={`${String(shown.serial)}-${String(index)}`}>
          <h4 className="flex flex-wrap items-baseline gap-x-2.5 border-b border-rule pb-1.5 text-subhead font-semibold">
            <span>{part.title}</span>
            {part.points !== "" && (
              <span className="text-footnote font-normal text-muted">{part.points}</span>
            )}
          </h4>
          <ol className="m-0! list-none p-0!">
            {part.questions.map((question, offset) => (
              <TicketQuestion
                course={course}
                // The place in the ticket, not the question: a swap must keep the focus on its button.
                key={`${String(shown.serial)}-${String(offset)}`}
                number={numbers[index]?.[offset] ?? ""}
                onSwap={
                  nextSimilar(bank, shown.parts, question) === undefined
                    ? undefined
                    : () => {
                        onSwap(question, numbers[index]?.[offset] ?? "");
                      }
                }
                prepId={prepId}
                proofs={part.proofs}
                question={question}
                topicTitle={bank.topicSections ? bank.topics[question.topic] : undefined}
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
};

/** Disabled until the bank loads, and while no topic is chosen (the hint under it says why). */
const GenerateButton = ({
  isEmpty,
  onDraw,
}: {
  readonly isEmpty: boolean;
  readonly onDraw: (() => void) | undefined;
}) => (
  <button
    aria-describedby={isEmpty ? "ticket-topics-empty" : undefined}
    className={`${BUTTON_PRIMARY} min-h-11`}
    disabled={onDraw === undefined || isEmpty}
    onClick={onDraw}
    type="button"
  >
    Сгенерировать
  </button>
);

const HEADER = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3";
const CAPTION = "m-0 min-w-0 flex-1 basis-64 text-body text-muted";

/** Nothing is on screen until the reader generates a ticket. */
const useTicket = (bank: TicketBank, prepId: string) => {
  const [shown, setShown] = useState<Shown | undefined>(undefined);
  return {
    draw: (topics: ReadonlySet<string>): void => {
      const serial = (shown?.serial ?? 0) + 1;
      const next = {
        parts: drawTicket(bank, { topics }),
        title: `${hasVariants(prepId) ? "Вариант" : "Билет"} ${String(serial)}`,
      };
      setShown({ ...next, announcement: announce(next), serial });
    },
    shown,
    /** Keeps `serial`: the other questions stay open as they are. */
    swap: (question: Question, number: string): void => {
      if (shown !== undefined) {
        setShown({
          ...shown,
          announcement: `Вопрос ${number} заменен`,
          parts: swapQuestion(bank, shown.parts, question),
        });
      }
    },
  };
};

const LoadedGenerator = ({ bank, course, prepId }: Props & { readonly bank: TicketBank }) => {
  const { draw, shown, swap } = useTicket(bank, prepId);
  const topics = useMemo(() => bankTopics(bank), [bank]);
  const [chosen, choose] = useChosenTopics(course, prepId, topics);
  const isEmpty = chosen.size === 0;
  return (
    <>
      <div className={HEADER}>
        {bank.about !== "" && <p className={CAPTION}>{bank.about}</p>}
        <GenerateButton
          isEmpty={isEmpty}
          onDraw={() => {
            draw(chosen);
          }}
        />
      </div>
      {topics.length > 1 && (
        <TopicFilter chosen={chosen} names={bank.topics} onChange={choose} topics={topics} />
      )}
      {isEmpty && (
        <p className="mt-2 mb-0 text-subhead text-muted" id="ticket-topics-empty">
          Выбери хотя бы одну тему.
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {/* A new node each time: the same words twice in a row are read out twice. */}
        <span
          key={[
            shown?.serial,
            ...(shown?.parts.flatMap((part) => part.questions.map(({ id }) => id)) ?? []),
          ].join(" ")}
        >
          {shown?.announcement}
        </span>
      </p>
      {shown !== undefined && (
        <Ticket bank={bank} course={course} onSwap={swap} prepId={prepId} shown={shown} />
      )}
    </>
  );
};

export const TicketGenerator = ({ course, prepId }: Props) => {
  const { data: bank, isError } = useQuery(ticketBankQuery(course, prepId));
  return (
    <div
      aria-label={hasVariants(prepId) ? "Генератор вариантов" : "Генератор билетов"}
      className="mt-5 rounded-lg border border-rule bg-card px-4 py-5 sm:px-6"
      role="region"
    >
      {bank === undefined ? (
        <div className={HEADER}>
          <p className={CAPTION}>
            {isError ? "Не удалось загрузить банк вопросов." : "Загрузка вопросов…"}
          </p>
          <GenerateButton isEmpty={false} onDraw={undefined} />
        </div>
      ) : (
        <LoadedGenerator bank={bank} course={course} prepId={prepId} />
      )}
    </div>
  );
};
