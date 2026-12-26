import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import type { TicketQuestion as Question, TicketBank } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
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
import { fadeOnce } from "#web/shared/ui/fade-once.ts";
import { GENERATOR_CARD, GeneratorSkeleton } from "#web/shared/ui/skeleton.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";
import { useHasChanged } from "#web/shared/ui/use-has-changed.ts";

import { BankFailure } from "./bank-failure.tsx";
import { forgetSpoilers } from "./open-spoilers.ts";
import { TicketQuestion } from "./question.tsx";
import { TopicFilter } from "./topic-filter.tsx";
import { useChosenTopics } from "./use-chosen-topics.ts";
import { useReturnToQuestion } from "./use-return-to-question.ts";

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
};

const announce = (parts: readonly TicketPart[]): string => {
  const count = parts.flatMap((part) => part.questions).length;
  return `Новый вариант: ${String(count)} ${plural(count, ["вопрос", "вопроса", "вопросов"])}`;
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
  const numbers = questionNumbers(shown.parts);
  const isRedrawn = useHasChanged(String(shown.serial));
  const ref = useRef<HTMLDivElement>(null);
  useReturnToQuestion(`${course}/${prepId}/ticket`, ref);
  return (
    <div className="mt-6" ref={ref}>
      {shown.parts.map((part, index) => (
        <section
          className="mt-4 first:mt-0"
          key={`${String(shown.serial)}-${String(index)}`}
          {...fadeOnce(isRedrawn)}
        >
          <h3 className="m-0 flex flex-wrap items-baseline gap-x-2.5 border-b border-rule pb-1.5 text-subhead font-semibold">
            <span>{part.title}</span>
            {part.points !== "" && (
              <span className="text-footnote font-normal text-muted">{part.points}</span>
            )}
          </h3>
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

/** Disabled while no topic is chosen (the hint under it says why). */
const GenerateButton = ({
  isEmpty,
  onDraw,
}: {
  readonly isEmpty: boolean;
  readonly onDraw: () => void;
}) => (
  <button
    aria-describedby={isEmpty ? "ticket-topics-empty" : undefined}
    className={`${BUTTON_PRIMARY} min-h-11 justify-center max-sm:w-full`}
    disabled={isEmpty}
    onClick={onDraw}
    type="button"
  >
    Сгенерировать
  </button>
);

/** The last ticket of a bank, so that «Назад» from a lecture shows the one whose link was followed. */
const lastShown = new WeakMap<TicketBank, Shown>();

/** The page opens with a ticket; «Сгенерировать» replaces it in place, without moving the page. */
const useTicket = (bank: TicketBank, topics: ReadonlySet<string>) => {
  const [shown, setShown] = useState<Shown>(
    () =>
      lastShown.get(bank) ?? { announcement: "", parts: drawTicket(bank, { topics }), serial: 0 },
  );
  useEffect(() => {
    lastShown.set(bank, shown);
  }, [bank, shown]);
  return {
    draw: (from: ReadonlySet<string>): void => {
      const parts = drawTicket(bank, { topics: from });
      forgetSpoilers(shown.parts.flatMap((part) => part.questions));
      setShown({ announcement: announce(parts), parts, serial: shown.serial + 1 });
    },
    shown,
    /** Keeps `serial`: the other questions stay open as they are. */
    swap: (question: Question, number: string): void => {
      forgetSpoilers([question]);
      setShown({
        ...shown,
        announcement: `Вопрос ${number} заменен`,
        parts: swapQuestion(bank, shown.parts, question),
      });
    },
  };
};

const LoadedGenerator = ({ bank, course, prepId }: Props & { readonly bank: TicketBank }) => {
  const topics = useMemo(() => bankTopics(bank), [bank]);
  const [chosen, choose] = useChosenTopics(course, prepId, topics);
  const { draw, shown, swap } = useTicket(bank, chosen);
  const isEmpty = chosen.size === 0;
  return (
    <div aria-label="Генератор вариантов" className={GENERATOR_CARD} role="region">
      <TopicFilter
        chosen={chosen}
        groups={bank.topicGroups}
        names={bank.topics}
        onChange={(next) => {
          choose(next);
          // Nothing to keep on an empty screen: the first topic brings a ticket by itself.
          if (shown.parts.length === 0 && next.size > 0) {
            draw(next);
          }
        }}
        topics={topics}
      >
        <GenerateButton
          isEmpty={isEmpty}
          onDraw={() => {
            draw(chosen);
          }}
        />
      </TopicFilter>
      {isEmpty && (
        <p className="mt-2 mb-0 text-subhead text-muted" id="ticket-topics-empty">
          Выбери хотя бы одну тему.
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {/* A new node each time: the same words twice in a row are read out twice. */}
        <span
          key={[
            shown.serial,
            ...shown.parts.flatMap((part) => part.questions.map(({ id }) => id)),
          ].join(" ")}
        >
          {shown.announcement}
        </span>
      </p>
      <Ticket bank={bank} course={course} onSwap={swap} prepId={prepId} shown={shown} />
    </div>
  );
};

export const TicketGenerator = ({ course, prepId }: Props) => {
  const { data: bank, error } = useQuery(ticketBankQuery(course, prepId));
  // The prerendered page has the skeleton: a random ticket would not match it during hydration.
  const isHydrated = useBrowserValue(() => true, false);
  if (bank !== undefined && isHydrated) {
    return <LoadedGenerator bank={bank} course={course} prepId={prepId} />;
  }
  return error === null ? (
    <GeneratorSkeleton />
  ) : (
    <BankFailure className={GENERATOR_CARD} error={error} />
  );
};
