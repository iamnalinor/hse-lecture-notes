import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import type { TicketQuestion as Question, TicketBank, TicketSample } from "#web/domain/schemas.ts";

import { ticketBankQuery } from "#web/api/queries.ts";
import { hasVariants } from "#web/domain/preps.ts";
import { plural } from "#web/domain/text.ts";
import {
  bankTopics,
  drawTicket,
  nextSimilar,
  questionNumbers,
  sampleTicket,
  swapQuestion,
  type TicketPart,
} from "#web/domain/tickets.ts";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "#web/shared/ui/button.ts";

import { TicketQuestion } from "./question.tsx";
import { TopicFilter } from "./topic-filter.tsx";
import { useChosenTopics } from "./use-chosen-topics.ts";

type Props = { readonly course: string; readonly prepId: string };

/**
The ticket on screen. `serial` counts what the reader opened and remounts the questions, so every new
ticket starts with answers closed; 0 is the sample shown on load, which must not scroll the page.
`generated` numbers the drawn tickets. `sample` is the ready variant on screen while it is untouched:
with a question swapped it is not that real paper any more, and neither its title nor its button may say so.
*/
type Shown = {
  /** Read out for screen readers; empty for the sample shown on load. */
  readonly announcement: string;
  readonly generated: number;
  readonly parts: readonly TicketPart[];
  readonly sample: TicketSample | undefined;
  readonly serial: number;
  readonly title: string;
};

const announce = ({ parts, title }: Pick<Shown, "parts" | "title">): string => {
  const count = parts.flatMap((part) => part.questions).length;
  return `${title}: ${String(count)} ${plural(count, ["вопрос", "вопроса", "вопросов"])}`;
};

const firstSample = (bank: TicketBank): Shown | undefined => {
  const sample = bank.samples[0];
  return sample === undefined
    ? undefined
    : {
        announcement: "",
        generated: 0,
        parts: sampleTicket(bank, sample),
        sample,
        serial: 0,
        title: sample.title,
      };
};

/** The bank's own caption (`about`): what a generated set holds; then how many questions there are. */
const describe = (bank: TicketBank): string => {
  const size = bank.questions.length;
  const total = `В банке ${String(size)} ${plural(size, ["вопрос", "вопроса", "вопросов"])}.`;
  return bank.about === "" ? total : `${bank.about} ${total}`;
};

/** Brings a freshly drawn ticket into view and moves focus to its heading (instant under `prefers-reduced-motion`). */
const useRevealOnDraw = (serial: number) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = headingRef.current;
    if (element === null || serial === 0) {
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

type SamplesProps = {
  readonly onOpen: (sample: TicketSample) => void;
  readonly samples: readonly TicketSample[];
  readonly shown: TicketSample | undefined;
};

/** Ready variants next to «Сгенерировать»: the one on screen is marked. */
const Samples = ({ onOpen, samples, shown }: SamplesProps) => (
  <div aria-label="Готовые варианты" className="mt-4 flex flex-wrap gap-2" role="group">
    {samples.map((sample) => (
      <button
        aria-pressed={sample === shown}
        className={`${BUTTON_SECONDARY} aria-pressed:border-ink/40 aria-pressed:bg-wash`}
        key={sample.title}
        onClick={() => {
          onOpen(sample);
        }}
        type="button"
      >
        {sample.title}
      </button>
    ))}
  </div>
);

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

/** The ticket on screen: the bank's first sample until the reader opens or generates another. */
const useTicket = (bank: TicketBank, prepId: string) => {
  const [opened, setOpened] = useState<Shown | undefined>(undefined);
  const initial = useMemo(() => firstSample(bank), [bank]);
  const shown = opened ?? initial;
  const { generated, serial } = shown ?? { generated: 0, serial: 0 };
  const show = (
    next: Pick<Shown, "parts" | "sample" | "title"> & { readonly generated?: number },
  ): void => {
    setOpened({ announcement: announce(next), generated, serial: serial + 1, ...next });
  };
  return {
    draw: (topics: ReadonlySet<string>): void => {
      const number = generated + 1;
      const noun = hasVariants(prepId) ? "Вариант" : "Билет";
      show({
        generated: number,
        parts: drawTicket(bank, { topics }),
        sample: undefined,
        title: `${noun} ${String(number)}`,
      });
    },
    openSample: (sample: TicketSample): void => {
      show({ parts: sampleTicket(bank, sample), sample, title: sample.title });
    },
    shown,
    /** Keeps `serial`: the other questions stay open as they are. */
    swap: (question: Question, number: string): void => {
      if (shown === undefined) {
        return;
      }
      const { sample, title } = shown;
      setOpened({
        ...shown,
        announcement: `Вопрос ${number} заменен`,
        parts: swapQuestion(bank, shown.parts, question),
        sample: undefined,
        title: sample === undefined ? title : `${title}, с заменами`,
      });
    },
  };
};

const LoadedGenerator = ({ bank, course, prepId }: Props & { readonly bank: TicketBank }) => {
  const { draw, openSample, shown, swap } = useTicket(bank, prepId);
  const topics = useMemo(() => bankTopics(bank), [bank]);
  const [chosen, choose] = useChosenTopics(course, prepId, topics);
  const isEmpty = chosen.size === 0;
  return (
    <>
      <div className={HEADER}>
        <p className={CAPTION}>{describe(bank)}</p>
        <GenerateButton
          isEmpty={isEmpty}
          onDraw={() => {
            draw(chosen);
          }}
        />
      </div>
      {bank.samples.length > 0 && (
        <Samples onOpen={openSample} samples={bank.samples} shown={shown?.sample} />
      )}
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
