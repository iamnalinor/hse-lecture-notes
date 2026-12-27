import {
  ACADEMIC_YEAR,
  type CourseInfo,
  COURSES,
  type CourseSymbol,
  findCourse,
} from "../../src/domain/courses.ts";
import {
  type OgImageId,
  ogImagePath,
  pageOgImagePath,
  type SitePage,
} from "../../src/domain/seo.ts";

export type Card = {
  readonly brandNote?: string;
  readonly isDocument?: boolean;
  readonly note: string;
  readonly symbol?: CourseSymbol | undefined;
  readonly title: string;
  readonly titleSize?: number;
};

const courseCard = (course: CourseInfo): Card => ({
  note: `Лектор — ${course.lecturer}`,
  symbol: course.symbol,
  title: course.name,
  titleSize: course.name.length > 25 ? 80 : 96,
});

const siteCard: Card = {
  brandNote: `1 курс ${ACADEMIC_YEAR}`,
  note: COURSES.map((course) => course.name).join(" · "),
  title: "Конспекты лекций",
};

/** Covers of the home page and the course pages. */
export const commonCovers = (output: URL): { card: Card; output: URL }[] => {
  const cards = new Map<OgImageId, Card>([
    ["site", siteCard],
    ...COURSES.map((course): [OgImageId, Card] => [course.id, courseCard(course)]),
  ]);
  return [...cards].map(([id, card]) => ({ card, output: new URL(ogImagePath(id), output) }));
};

/** Covers of individual document pages (lectures, theory, syllabi, preps). */
export const documentCovers = (
  pages: readonly SitePage[],
  output: URL,
): { card: Card; output: URL }[] =>
  pages
    .map((page) =>
      page.cover === undefined
        ? undefined
        : {
            card: {
              ...page.cover,
              isDocument: true,
              symbol: findCourse(page.image)?.symbol,
              titleSize: 80,
            },
            output: new URL(pageOgImagePath(page), output),
          },
    )
    .filter((image) => image !== undefined);
