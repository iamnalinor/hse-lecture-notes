/** The bank of a variant generator (`bank.json` of a prep page) and how problems are drawn from it. */

export type BankQuestion = {
  id: string;
  kind: string;
  topic?: string;
  text: string;
  answer?: string;
  /** Full walkthrough of a problem, next to the result in `answer`; of theory, the statement with its proof. */
  solution?: string;
  refs?: (string | { id: string; doc: string })[];
};
export type TicketPart = {
  kind: string;
  title: string;
  count: number;
  /** The questions are items а), б)… of one numbered task. */
  joint?: boolean;
};
/** A ticket item is a part, or `one_of`: alternative lists of parts, of which one is taken. */
export type TicketItem = TicketPart | { one_of: TicketPart[][] };
export type Bank = {
  ticket: TicketItem[];
  questions: BankQuestion[];
};

/** Random order: sort by a random key per item (fine for a few hundred problems). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, key: random() }))
    .toSorted((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

export type Drawn = { question: BankQuestion; number?: string };

const ITEM_LETTERS = "абвгдежз";

/** The numbers the generator of the site gives: a `joint` part takes one number with letters. */
function numbered(parts: readonly { isJoint: boolean; questions: BankQuestion[] }[]): Drawn[] {
  let last = 0;
  return parts.flatMap(({ isJoint, questions }) => {
    if (isJoint && questions.length > 1) {
      last += 1;
      return questions.map((question, index) => ({
        question,
        number: `${String(last)}${ITEM_LETTERS.charAt(index)}`,
      }));
    }
    return questions.map((question) => {
      last += 1;
      return { question, number: String(last) };
    });
  });
}

/** A whole ticket: its own number of each kind; of alternatives, one that has questions in the pool. */
function drawVariant(bank: Bank, pool: readonly BankQuestion[], random: () => number): Drawn[] {
  const ofKind = (kind: string): BankQuestion[] => pool.filter((q) => q.kind === kind);
  const parts = bank.ticket.flatMap((item) => {
    if (!("one_of" in item)) {
      return [item];
    }
    const live = item.one_of.filter((option) => option.some((t) => ofKind(t.kind).length > 0));
    return live[Math.min(Math.floor(random() * live.length), live.length - 1)] ?? [];
  });
  return numbered(
    parts.map((t) => ({
      isJoint: t.joint === true,
      questions: shuffled(ofKind(t.kind), random).slice(0, t.count),
    })),
  );
}

/** `count` random problems, or a whole variant. */
export function drawProblems(
  bank: Bank,
  pool: readonly BankQuestion[],
  { count, isVariant, random }: { count: number; isVariant: boolean; random: () => number },
): Drawn[] {
  return isVariant
    ? drawVariant(bank, pool, random)
    : shuffled(pool, random)
        .slice(0, count)
        .map((question) => ({ question }));
}
