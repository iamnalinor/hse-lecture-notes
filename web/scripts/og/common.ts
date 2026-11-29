import type { Card } from "./render.ts";

import { type CourseId, type CourseInfo, COURSES } from "../../src/domain/courses.ts";
import { type OgImageId, ogImagePath } from "../../src/domain/seo.ts";

const OFFER: Readonly<Record<CourseId, string>> = {
  aiya: "Теория · ПУД",
  algebra: "Теория · ПУД · подготовка к КР и экзамену",
  calculus: "Теория · ПУД · подготовка к КР, коллоквиуму и квизам",
  discrete: "Теория · ПУД · подготовка к КР",
};

const courseCard = (course: CourseInfo): Card => ({
  note: `Лектор — ${course.lecturer}`,
  offer: OFFER[course.id],
  symbol: course.symbol,
  title: course.name,
  // At 92px a title longer than ~25 characters takes three lines and pushes the footer off the card.
  titleSize: course.name.length > 25 ? 72 : 92,
});

const siteCard: Card = {
  brandNote: "1 курс 2026/27",
  note: COURSES.map((course) => course.name).join(" · "),
  offer: "Теория · ПУД · подготовка к КР и коллоквиумам",
  title: "Конспекты лекций",
};

const cards = new Map<OgImageId, Card>([
  ["site", siteCard],
  ...COURSES.map((course): [OgImageId, Card] => [course.id, courseCard(course)]),
]);

export const commonCovers = (output: URL): { card: Card; output: URL }[] =>
  [...cards].map(([id, card]) => ({ card, output: new URL(ogImagePath(id), output) }));
