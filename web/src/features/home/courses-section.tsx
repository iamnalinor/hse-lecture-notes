import { Link } from "react-router";

import type { LectureEntry, PrepEntry } from "#web/domain/schemas.ts";

import { COURSES } from "#web/domain/courses.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { plural } from "#web/domain/text.ts";
import { showContestsIntent } from "#web/shared/layout/contests-intent.ts";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";

import { CourseCard } from "./course-card.tsx";
import { SectionTitle } from "./section-title.tsx";

type Props = {
  readonly lectures: Readonly<Record<string, readonly LectureEntry[]>>;
  readonly legalCount?: number | undefined;
  readonly preps: Readonly<Record<string, readonly PrepEntry[]>>;
  readonly today: string;
};

export const CoursesSection = ({ lectures, legalCount = 0, preps, today }: Props) => (
  <section className="@container border-t border-rule py-10 sm:py-16" id="courses">
    <div className="mb-7">
      <SectionTitle>Курсы</SectionTitle>
    </div>
    <div className="grid gap-5 @min-[40rem]:grid-cols-2">
      {COURSES.map((course) => (
        <CourseCard
          course={course}
          key={course.id}
          lectures={lectures[course.id] ?? []}
          preps={preps[course.id] ?? []}
          today={today}
        />
      ))}
      {legalCount > 0 && (
        <ResourceLink title={LEGAL_TITLE} to={paths.legal()}>
          ПОПАТКУС, переводы, академ, стипендии и правила ВШЭ ·&nbsp;{legalCount}{" "}
          {plural(legalCount, ["документ", "документа", "документов"])}
        </ResourceLink>
      )}
      <ResourceLink onIntent={showContestsIntent} title="ejudge" to={paths.contests()}>
        Контесты по АиАЯ, задачи, посылки и результаты
      </ResourceLink>
    </div>
  </section>
);

function ResourceLink({
  children,
  onIntent,
  title,
  to,
}: {
  readonly children: React.ReactNode;
  readonly onIntent?: () => void;
  readonly title: string;
  readonly to: string;
}) {
  return (
    <Link
      className="group flex items-center justify-between gap-4 rounded-xl border border-rule bg-card px-4.5 py-4 text-ink no-underline transition-colors hover:bg-wash/50 sm:px-5.5 sm:py-4.5"
      onFocus={onIntent}
      onPointerEnter={onIntent}
      onTouchStart={onIntent}
      to={to}
    >
      <span className="min-w-0">
        <span className="block text-title3/tight font-bold">{title}</span>
        <span className="mt-1 block text-footnote text-muted">{children}</span>
      </span>
      <span className="shrink-0 text-faint transition-colors group-hover:text-ink">
        <ArrowUpRightIcon size={18} />
      </span>
    </Link>
  );
}
