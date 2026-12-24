import type { ReactNode } from "react";

import { Link } from "react-router";

import type { LectureEntry, PrepEntry } from "#web/domain/schemas.ts";

import { COURSES } from "#web/domain/courses.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE } from "#web/domain/pud.ts";
import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";
import { COURSE_CARDS, HOME_COURSES, RESOURCE_TILES } from "#web/shared/ui/page-layout.ts";

import { CourseCard } from "./course-card.tsx";
import { type Look, LookSwitch, useLooks } from "./look-switch.tsx";
import { SectionTitle } from "./section-title.tsx";
import { type ResourceTone, TileScene } from "./tile-scenes.tsx";

type Props = {
  readonly lectures: Readonly<Record<string, readonly LectureEntry[]>>;
  readonly preps: Readonly<Record<string, readonly PrepEntry[]>>;
  readonly today: string;
};

const RESOURCE =
  "group relative flex items-start justify-between gap-4 overflow-hidden rounded-xl border border-rule bg-card px-4.5 py-4 text-ink no-underline transition-colors hover:bg-wash/50 data-[look=scene]:min-h-31 sm:px-5.5 sm:py-4.5";

type ResourceProps = {
  readonly children: ReactNode;
  readonly look: Look;
  readonly title: string;
  readonly tone: ResourceTone;
};

const ResourceBody = ({ children, look, title, tone }: ResourceProps) => (
  <>
    {look === "scene" && <TileScene tone={tone} />}
    <span className={`relative min-w-0 ${look === "scene" ? "max-w-[52%] sm:max-w-[58%]" : ""}`}>
      <span className="block text-title3/tight font-bold">{title}</span>
      <span className="mt-1 block text-footnote text-pretty text-muted">{children}</span>
    </span>
    <span className="relative shrink-0 text-faint transition-colors group-hover:text-ink">
      <ArrowUpRightIcon size={18} />
    </span>
  </>
);

const ResourceLink = ({ to, ...body }: ResourceProps & { readonly to: string }) => (
  <Link className={RESOURCE} data-look={body.look} data-tone={body.tone} to={to}>
    <ResourceBody {...body} />
  </Link>
);

export const CoursesSection = ({ lectures, preps, today }: Props) => {
  const looks = useLooks();
  return (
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
            look={looks.courses}
            preps={preps[course.id] ?? []}
            today={today}
          />
        ))}
      </div>
      <div className={RESOURCE_TILES}>
        <ResourceLink look={looks.legal} title={LEGAL_TITLE} to={paths.legal()} tone="legal">
          ПОПАТКУС, переводы, академ, стипендии и правила ВШЭ
        </ResourceLink>
        <ResourceLink look={looks.pud} title={PUD_TITLE} to={paths.pudList()} tone="pud">
          Формулы оценок, контрольные и экзамены, содержание курсов
        </ResourceLink>
        <ContestEntryLink className={RESOURCE} data-look={looks.judge} data-tone="judge">
          <ResourceBody look={looks.judge} title="Better Judge" tone="judge">
            Редизайн ejudge для АиАЯ со встроенным редактором кода
          </ResourceBody>
        </ContestEntryLink>
      </div>
      <LookSwitch looks={looks} />
    </section>
  );
};
