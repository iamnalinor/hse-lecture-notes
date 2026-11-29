import {
  COURSE_DOC_BUTTONS,
  COURSE_DOC_ORDER,
  type CourseDocId,
} from "../../src/domain/course-docs.ts";
import {
  type CourseId,
  type CourseInfo,
  COURSES,
  type CourseSymbol,
} from "../../src/domain/courses.ts";
import { type PrepKind, prepKind } from "../../src/domain/preps.ts";
import { type OgImageId, ogImagePath } from "../../src/domain/seo.ts";

export type Card = {
  readonly brandNote?: string;
  readonly isDocument?: boolean;
  readonly note: string;
  readonly offer?: string;
  readonly symbol?: CourseSymbol | undefined;
  readonly title: string;
  readonly titleSize?: number;
};

/** What a course has besides lectures; the offer line at the bottom of its cover lists it. */
export type CourseContents = {
  readonly docs: readonly CourseDocId[];
  readonly preps: readonly string[];
};

/** "подготовка к …": dative of each kind, singular for one prep and plural for several. */
const PREP_DATIVE: Readonly<Record<PrepKind, readonly [one: string, many: string]>> = {
  kr: ["КР", "КР"],
  colloq: ["коллоквиуму", "коллоквиумам"],
  exam: ["экзамену", "экзаменам"],
  quiz: ["квизу", "квизам"],
};

const PREP_KINDS = ["kr", "colloq", "exam", "quiz"] as const satisfies readonly PrepKind[];

const listOf = (items: readonly string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} и ${items.at(-1) ?? ""}`;

const prepTarget = (kind: PrepKind, count: number, isPlural: boolean): string | undefined => {
  if (count === 0) {
    return undefined;
  }
  const [one, many] = PREP_DATIVE[kind];
  return isPlural || count > 1 ? many : one;
};

/** The site cover speaks of all courses at once, so it always uses the plural. */
const offer = ({ docs, preps }: CourseContents, isPlural = false): string | undefined => {
  const kinds = preps.map((id) => prepKind(id));
  const prepTargets = PREP_KINDS.map((kind) =>
    prepTarget(kind, kinds.filter((each) => each === kind).length, isPlural),
  ).filter((target) => target !== undefined);
  const parts = [
    ...docs.map((doc) => COURSE_DOC_BUTTONS[doc]),
    ...(prepTargets.length > 0 ? [`подготовка к ${listOf(prepTargets)}`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : undefined;
};

const withOffer = (line: string | undefined): Pick<Card, "offer"> =>
  line === undefined ? {} : { offer: line };

const courseCard = (course: CourseInfo, contents: CourseContents): Card => ({
  note: `Лектор — ${course.lecturer}`,
  ...withOffer(offer(contents)),
  symbol: course.symbol,
  title: course.name,
  // At 92px a title longer than ~25 characters takes three lines and pushes the footer off the card.
  titleSize: course.name.length > 25 ? 72 : 92,
});

const siteCard = (all: CourseContents): Card => ({
  brandNote: "1 курс 2026/27",
  note: COURSES.map((course) => course.name).join(" · "),
  ...withOffer(offer(all, true)),
  title: "Конспекты лекций",
});

/** Covers of the home page and the course pages, drawn from what the courses currently have. */
export const commonCovers = (
  contents: ReadonlyMap<CourseId, CourseContents>,
  output: URL,
): { card: Card; output: URL }[] => {
  const ofCourse = (id: CourseId): CourseContents => contents.get(id) ?? { docs: [], preps: [] };
  const all: CourseContents = {
    docs: COURSE_DOC_ORDER.filter((doc) =>
      COURSES.some((course) => ofCourse(course.id).docs.includes(doc)),
    ),
    preps: COURSES.flatMap((course) => ofCourse(course.id).preps),
  };
  const cards = new Map<OgImageId, Card>([
    ["site", siteCard(all)],
    ...COURSES.map((course): [OgImageId, Card] => [
      course.id,
      courseCard(course, ofCourse(course.id)),
    ]),
  ]);
  return [...cards].map(([id, card]) => ({ card, output: new URL(ogImagePath(id), output) }));
};
