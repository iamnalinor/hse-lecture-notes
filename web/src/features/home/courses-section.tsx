import type { ReactNode } from "react";

import { Link } from "react-router";

import type { LectureEntry, PrepEntry } from "#web/domain/schemas.ts";

import { COURSES } from "#web/domain/courses.ts";
import { CALCULATOR_TITLE, GRADES_TITLE } from "#web/domain/grades.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE } from "#web/domain/pud.ts";
import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";
import {
  COURSE_CARDS,
  HOME_COURSES,
  JUDGE_TILE,
  RESOURCE_TILE,
  RESOURCE_TILES,
} from "#web/shared/ui/page-layout.ts";

import { CourseCard } from "./course-card.tsx";
import { SectionTitle } from "./section-title.tsx";
import { type ResourceTone, TileScene } from "./tile-scenes.tsx";

type Props = {
  readonly lectures: Readonly<Record<string, readonly LectureEntry[]>>;
  readonly preps: Readonly<Record<string, readonly PrepEntry[]>>;
  readonly today: string;
};

const RESOURCE = `group relative flex items-start justify-between gap-2 overflow-hidden rounded-xl border border-rule bg-card px-4 py-3.5 text-ink no-underline transition-colors hover:bg-wash/50 @min-[60rem]:gap-4 @min-[60rem]:px-5.5 @min-[44rem]:py-4.5 ${RESOURCE_TILE}`;

type ResourceProps = {
  readonly children: ReactNode;
  readonly title: string;
  readonly tone: ResourceTone;
};

const ResourceBody = ({ children, title, tone }: ResourceProps) => (
  <>
    <TileScene tone={tone} />
    <span className="relative min-w-0 @min-[60rem]:max-w-[58%]">
      <span className="block text-body/tight font-bold @min-[60rem]:text-title3/tight">
        {title}
      </span>
      <span className="mt-1 hidden text-footnote text-pretty text-muted @min-[44rem]:block">
        {children}
      </span>
    </span>
    <span className="relative shrink-0 text-faint transition-colors group-hover:text-ink">
      <ArrowUpRightIcon size={18} />
    </span>
  </>
);

const ResourceLink = ({ to, ...body }: ResourceProps & { readonly to: string }) => (
  <Link className={RESOURCE} data-tone={body.tone} to={to}>
    <ResourceBody {...body} />
  </Link>
);

export const CoursesSection = ({ lectures, preps, today }: Props) => (
  <section className={HOME_COURSES} id="courses">
    <div className="mb-7">
      <SectionTitle>Курсы</SectionTitle>
    </div>
    <div className={COURSE_CARDS}>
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
    <div className={RESOURCE_TILES}>
      <ResourceLink title={PUD_TITLE} to={paths.pudList()} tone="pud">
        Формулы оценок, контрольные и экзамены, содержание курсов
      </ResourceLink>
      <ResourceLink title={LEGAL_TITLE} to={paths.legal()} tone="legal">
        ПОПАТКУС, переводы, академ, стипендии и правила ВШЭ
      </ResourceLink>
      <ContestEntryLink className={`${RESOURCE} ${JUDGE_TILE}`} data-tone="judge">
        <ResourceBody title="Better Judge" tone="judge">
          Редизайн ejudge для АиАЯ со встроенным редактором кода
        </ResourceBody>
      </ContestEntryLink>
      <ResourceLink title={CALCULATOR_TITLE} to={paths.calculator()} tone="calculator">
        Какой выйдет итог по любому курсу при разных оценках
      </ResourceLink>
      <ResourceLink title={GRADES_TITLE} to={paths.grades()} tone="grades">
        Баллы за каждую работу и накопленная оценка
      </ResourceLink>
    </div>
  </section>
);
