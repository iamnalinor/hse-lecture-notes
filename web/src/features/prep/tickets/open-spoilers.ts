import type { TicketQuestion } from "#web/domain/schemas.ts";

type Spoiler = "answer" | "solution";

/** Spoilers left open in the ticket on screen, for «Назад» from a lecture. */
const open = new WeakMap<TicketQuestion, ReadonlySet<Spoiler>>();

export const isSpoilerOpen = (question: TicketQuestion, spoiler: Spoiler): boolean =>
  open.get(question)?.has(spoiler) === true;

export const rememberSpoiler = (
  question: TicketQuestion,
  spoiler: Spoiler,
  isOpen: boolean,
): void => {
  const others = [...(open.get(question) ?? [])].filter((entry) => entry !== spoiler);
  open.set(question, new Set(isOpen ? [...others, spoiler] : others));
};

/** For questions that leave the ticket: drawn again, they start closed. */
export const forgetSpoilers = (questions: readonly TicketQuestion[]): void => {
  for (const question of questions) {
    open.delete(question);
  }
};
