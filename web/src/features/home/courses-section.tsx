import type { ReactNode } from "react";

import { Link } from "react-router";

import type { LectureEntry, PrepEntry } from "#web/domain/schemas.ts";

import { COURSES } from "#web/domain/courses.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE } from "#web/domain/pud.ts";
import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";

import { CourseCard } from "./course-card.tsx";
import { SectionTitle } from "./section-title.tsx";

type Props = {
  readonly lectures: Readonly<Record<string, readonly LectureEntry[]>>;
  readonly preps: Readonly<Record<string, readonly PrepEntry[]>>;
  readonly today: string;
};

const RESOURCE =
  "group flex items-center justify-between gap-4 rounded-xl border border-rule bg-card px-4.5 py-4 text-ink no-underline transition-colors hover:bg-wash/50 sm:px-5.5 sm:py-4.5";

type ResourceProps = { readonly children: ReactNode; readonly title: string };

const ResourceText = ({ children, title }: ResourceProps) => (
  <>
    <span className="min-w-0 self-start">
      <span className="block text-title3/tight font-bold">{title}</span>
      <span className="mt-1 block text-footnote text-pretty text-muted">{children}</span>
    </span>
    <span className="shrink-0 text-faint transition-colors group-hover:text-ink">
      <ArrowUpRightIcon size={18} />
    </span>
  </>
);

const ResourceLink = ({ children, title, to }: ResourceProps & { readonly to: string }) => (
  <Link className={RESOURCE} to={to}>
    <ResourceText title={title}>{children}</ResourceText>
  </Link>
);

export const CoursesSection = ({ lectures, preps, today }: Props) => (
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
    <div className="mt-5 grid gap-5 @min-[60rem]:grid-cols-3">
      <ResourceLink title={LEGAL_TITLE} to={paths.legal()}>
        ПОПАТКУС, переводы, академ, стипендии и правила ВШЭ
      </ResourceLink>
      <ContestEntryLink className={RESOURCE}>
        <ResourceText title="Better Judge">
          Редизайн ejudge для АиАЯ со встроенным редактором кода
        </ResourceText>
      </ContestEntryLink>
      <ResourceLink title={PUD_TITLE} to={paths.pudList()}>
        Формулы оценок, контрольные и экзамены, содержание курсов
      </ResourceLink>
    </div>
  </section>
);
