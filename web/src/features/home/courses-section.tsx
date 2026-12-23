import { Link } from "react-router";

import type { LectureEntry, PrepEntry } from "#web/domain/schemas.ts";

import { COURSES } from "#web/domain/courses.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { plural } from "#web/domain/text.ts";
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
  <section
    className="@container border-transparent pb-10 sm:border-t sm:py-16 lg:@min-[1008px]/reader:pt-0"
    id="courses"
  >
    <div className="mb-7">
      <SectionTitle>Курсы</SectionTitle>
    </div>
    {/* Two in a row on a tablet, the fifth across; on a desktop three courses above two wider ones. */}
    <div className="grid gap-5 @min-[40rem]:grid-cols-6 @min-[40rem]:*:col-span-3 @min-[40rem]:*:last:col-span-6 @min-[60rem]:*:col-span-2 @min-[60rem]:*:nth-[n+4]:col-span-3">
      {COURSES.map((course) => (
        <CourseCard
          course={course}
          key={course.id}
          lectures={lectures[course.id] ?? []}
          preps={preps[course.id] ?? []}
          today={today}
        />
      ))}
    </div>
    {legalCount > 0 && (
      <ResourceLink title={LEGAL_TITLE} to={paths.legal()}>
        ПОПАТКУС, переводы, академ, стипендии и правила ВШЭ ·&nbsp;{legalCount}{" "}
        {plural(legalCount, ["документ", "документа", "документов"])}
      </ResourceLink>
    )}
  </section>
);

function ResourceLink({
  children,
  title,
  to,
}: {
  readonly children: React.ReactNode;
  readonly title: string;
  readonly to: string;
}) {
  return (
    <Link
      className="group mt-5 flex items-center justify-between gap-4 rounded-xl border border-rule bg-card px-4.5 py-4 text-ink no-underline transition-colors hover:bg-wash/50 sm:px-5.5 sm:py-4.5"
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
