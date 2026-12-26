import type { TicketBank, TicketQuestion, TicketRef } from "./schemas.ts";

/**
A random ticket from the bank of a preparation page (`content/prep/<course>/<prep>-bank.yaml`): its parts go
in the order of `ticket`, each with `count` questions of its kind. Questions of one ticket come from
different topics while the bank allows it; otherwise any unused question of the kind is taken.
*/

/** `Math.random`-like: a number in `[0, 1)`. */
type Random = () => number;

export type TicketPart = {
  /** The questions are items а), б)… of one numbered task. */
  readonly joint: boolean;
  readonly kind: string;
  readonly points: string;
  /** Answers show the proofs of the referenced statements. */
  readonly proofs: boolean;
  readonly questions: readonly TicketQuestion[];
  readonly title: string;
};

const pick = <T>(items: readonly T[], random: Random): T | undefined =>
  items[Math.floor(random() * items.length)];

const drawOne = (
  questions: readonly TicketQuestion[],
  kind: string,
  taken: readonly TicketQuestion[],
): readonly TicketQuestion[] => {
  const free = questions.filter((question) => question.kind === kind && !taken.includes(question));
  const outside = (used: readonly TicketQuestion[]): readonly TicketQuestion[] => {
    const topics = new Set(used.map((question) => question.topic));
    return free.filter((question) => !topics.has(question.topic));
  };
  const fresh = outside(taken);
  if (fresh.length > 0) {
    return fresh;
  }
  const freshInKind = outside(taken.filter((question) => question.kind === kind));
  return freshInKind.length > 0 ? freshInKind : free;
};

type Draw = {
  readonly bank: TicketBank;
  readonly random: Random;
  /** Questions already in the ticket: never again, and their topics only as a last resort. */
  readonly taken: readonly TicketQuestion[];
};

const drawKind = (draw: Draw, kind: string, count: number): readonly TicketQuestion[] => {
  if (count <= 0) {
    return [];
  }
  const candidates = drawOne(draw.bank.questions, kind, draw.taken);
  // the topic first, so that a topic with many questions does not crowd out the others
  const topic = pick([...new Set(candidates.map((question) => question.topic))], draw.random);
  const next = pick(
    candidates.filter((question) => question.topic === topic),
    draw.random,
  );
  return next === undefined
    ? []
    : [next, ...drawKind({ ...draw, taken: [...draw.taken, next] }, kind, count - 1)];
};

const drawParts = (draw: Draw, entries: TicketBank["ticket"]): readonly TicketPart[] => {
  const [first, ...rest] = entries;
  if (first === undefined) {
    return [];
  }
  if ("oneOf" in first) {
    // a choice of variants (problem: two short items or one problem): one of them, then the rest;
    // under a topic filter only a variant that still has questions, unless none has
    const hasQuestions = (variant: (typeof first.oneOf)[number]): boolean =>
      variant.some((entry) => draw.bank.questions.some((question) => question.kind === entry.kind));
    const live = first.oneOf.filter((variant) => hasQuestions(variant));
    const variants = live.length > 0 ? live : first.oneOf;
    return drawParts(draw, [...(pick(variants, draw.random) ?? []), ...rest]);
  }
  const questions = drawKind(draw, first.kind, first.count);
  const tail = drawParts({ ...draw, taken: [...draw.taken, ...questions] }, rest);
  if (questions.length === 0) {
    // the chosen topics have nothing of this kind: the part is left out, not shown empty
    return tail;
  }
  const { count: _, ...format } = first;
  return [{ ...format, questions }, ...tail];
};

/**
`topics` narrows the draw to questions of these topics (the topic filter of the generator); parts
with no question left are dropped. Without it — the whole bank.
*/
export const drawTicket = (
  bank: TicketBank,
  { random = Math.random, topics }: { random?: Random; topics?: ReadonlySet<string> } = {},
): readonly TicketPart[] => {
  const questions =
    topics === undefined
      ? bank.questions
      : bank.questions.filter((question) => topics.has(question.topic));
  return drawParts({ bank: { ...bank, questions }, random, taken: [] }, bank.ticket);
};

const ticketFormat = (bank: TicketBank) =>
  bank.ticket.flatMap((entry) => ("oneOf" in entry ? entry.oneOf.flat() : entry));

const ticketKinds = (bank: TicketBank): ReadonlySet<string> =>
  new Set(ticketFormat(bank).map((part) => part.kind));

/**
What «Заменить задачу» puts in place of a question: the next one of the same kind and topic in the order of
the bank, from the start after the last, so repeated clicks go through all of them. Those on screen are skipped.
*/
export const nextSimilar = (
  bank: TicketBank,
  parts: readonly TicketPart[],
  question: TicketQuestion,
): TicketQuestion | undefined => {
  const shown = new Set(parts.flatMap((part) => part.questions.map((entry) => entry.id)));
  const start = bank.questions.findIndex((entry) => entry.id === question.id) + 1;
  return [...bank.questions.slice(start), ...bank.questions.slice(0, start)].find(
    (entry) =>
      entry.kind === question.kind && entry.topic === question.topic && !shown.has(entry.id),
  );
};

/** The ticket with one question swapped for the next similar one; the same ticket when there is none. */
export const swapQuestion = (
  bank: TicketBank,
  parts: readonly TicketPart[],
  question: TicketQuestion,
): readonly TicketPart[] => {
  const next = nextSimilar(bank, parts, question);
  return next === undefined
    ? parts
    : parts.map((part) => ({
        ...part,
        questions: part.questions.map((entry) => (entry.id === question.id ? next : entry)),
      }));
};

const ITEM_LETTERS = "абвгдежз";

/** Numbers through the whole ticket: a `joint` part takes one number with letters («1а», «1б»). */
export const questionNumbers = (parts: readonly TicketPart[]): readonly (readonly string[])[] => {
  const isJoint = (part: TicketPart): boolean => part.joint && part.questions.length > 1;
  return parts.map((part, partIndex) => {
    const first =
      parts
        .slice(0, partIndex)
        .reduce((sum, entry) => sum + (isJoint(entry) ? 1 : entry.questions.length), 0) + 1;
    return part.questions.map((_, index) =>
      isJoint(part) ? `${String(first)}${ITEM_LETTERS.charAt(index)}` : String(first + index),
    );
  });
};

/**
Topics a ticket can be drawn from: those with a question of a kind the ticket uses. Page order
(`bank.topics` follows the page's sections), then any topic missing from it.
*/
export const bankTopics = (bank: TicketBank): readonly string[] => {
  const kinds = ticketKinds(bank);
  const used = new Set(
    bank.questions.filter((question) => kinds.has(question.kind)).map((question) => question.topic),
  );
  const listed = Object.keys(bank.topics);
  return [
    ...listed.filter((topic) => used.has(topic)),
    ...[...used].filter((topic) => !listed.includes(topic)),
  ];
};

type OfficialList = {
  readonly questions: readonly TicketQuestion[];
  /** Empty when the kind has a single list. */
  readonly title: string;
};

/** Theory questions of a kind as the teacher lists them: the place in a list is the official number. */
export const officialLists = (bank: TicketBank, kind: string): readonly OfficialList[] => {
  const questions = bank.questions.filter((question) => question.kind === kind);
  const byId = new Map(questions.map((question) => [question.id, question]));
  return (
    bank.lists[kind]?.map((list) => ({
      questions: list.questions.flatMap((id) => byId.get(id) ?? []),
      title: list.title,
    })) ?? [{ questions, title: "" }]
  );
};

/** Whether the answers of this kind show the proofs of the referenced statements. */
export const hasProofs = (bank: TicketBank, kind: string): boolean =>
  ticketFormat(bank).some((part) => part.kind === kind && part.proofs);

/** References to proof outlines on the prep page itself use `rem:<prep>:proof-…`. */
const isOwnOutline = (ref: TicketRef, prepId: string): boolean =>
  ref.doc === prepId && ref.id.startsWith(`rem:${prepId}:proof-`);

/**
Which referenced statements bring their lecture proof into an answer that wants proofs. A proof
outline of the page covers the statements listed before it, and showing the lecture's full proof
as well would give the same proof twice; a statement after the last outline keeps its proof.
*/
export const refsWithProof = (refs: readonly TicketRef[], prepId: string): ReadonlySet<string> => {
  const lastOutline = refs.findLastIndex((ref) => isOwnOutline(ref, prepId));
  return new Set(refs.slice(lastOutline + 1).map((ref) => ref.id));
};
