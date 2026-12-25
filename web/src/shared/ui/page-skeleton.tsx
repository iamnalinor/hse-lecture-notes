/**
Placeholders shown while a page and its data load: the layout appears at once, no jump. The containers
are those of the pages (`page-layout.ts`), the blocks only roughly their size.
*/
import type { ReactNode } from "react";

import type { SkeletonKind } from "#web/domain/skeleton-kind.ts";

import {
  COURSE_ABOUT,
  COURSE_ASIDE,
  COURSE_CARDS,
  COURSE_HEADER,
  COURSE_LAYOUT,
  COURSE_LECTURES,
  COURSE_START,
  DOC_ASIDE,
  DOC_GRID,
  HOME_COURSES,
  HOME_INTRO,
  HOME_SHEET,
  JUDGE_TILE,
  PAGE_FRAME,
  RESOURCE_TILE,
  RESOURCE_TILES,
} from "./page-layout.ts";

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

const Bar = ({ className }: { readonly className: string }) => (
  <div className={`${BAR} ${className}`} />
);

/** One line of text: as tall as a line of `type`, with a bar as wide as `width`. */
const Line = ({ type, width }: { readonly type: string; readonly width: string }) => (
  <div className={`flex h-lh min-w-0 flex-1 items-center ${type}`}>
    <Bar className={`h-[0.7em] max-w-full ${width}`} />
  </div>
);

/** Lines of one text; every width is a key, so they differ. */
const Text = ({ type, widths }: { readonly type: string; readonly widths: readonly string[] }) => (
  <div>
    {widths.map((width) => (
      <Line key={width} type={type} width={width} />
    ))}
  </div>
);

const Buttons = ({ widths }: { readonly widths: readonly string[] }) =>
  widths.map((width) => <Bar className={`h-9 sm:h-10 ${width}`} key={width} />);

const PARAGRAPH = ["w-full", "w-[97%]", "w-[99%]", "w-[92%]", "w-3/5"];
const PROSE = "text-body/relaxed";
/** The home page and a course page: three lines of a lead on a desktop, more on a phone. */
const LEAD = "max-w-160 text-body/relaxed sm:text-title3/relaxed";

const Frame = ({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) => (
  <div aria-busy="true" aria-label="Загрузка" className={className} role="status">
    {children}
  </div>
);

const Home = () => (
  <Frame className={PAGE_FRAME}>
    <div className={HOME_INTRO}>
      <div className="min-w-0 lg:@min-[1008px]/reader:self-start">
        <div className="slogan-h1 mb-4">
          <Line type="leading-[1.05]" width="w-4/5 max-w-[30rem]!" />
          <Line type="leading-[1.05]" width="w-full max-w-[36rem]!" />
        </div>
        <div className={LEAD}>
          <Line type="" width="w-full" />
          <Line type="" width="w-4/5" />
          <div className="sm:hidden">
            <Line type="" width="w-2/5" />
          </div>
        </div>
      </div>
      <div className={HOME_SHEET}>
        <Bar className="h-60" />
      </div>
    </div>
    <div className={HOME_COURSES}>
      <div className="mb-7">
        <Line type="text-title1" width="w-28" />
      </div>
      <div className={COURSE_CARDS}>
        {["a", "b", "c", "d", "e"].map((card) => (
          <Bar className="h-60 rounded-xl sm:h-88" key={card} />
        ))}
      </div>
      <div className={RESOURCE_TILES}>
        <Bar className={`rounded-xl ${RESOURCE_TILE}`} />
        <Bar className={`rounded-xl ${RESOURCE_TILE}`} />
        <Bar className={`rounded-xl ${RESOURCE_TILE} ${JUDGE_TILE}`} />
        <Bar className={`rounded-xl ${RESOURCE_TILE}`} />
        <Bar className={`rounded-xl ${RESOURCE_TILE}`} />
      </div>
    </div>
  </Frame>
);

const AsideHeading = () => (
  <div className="mb-2 max-lg:hidden">
    <Line type="text-title3" width="w-32" />
  </div>
);

const Course = () => (
  <Frame className={PAGE_FRAME}>
    <div className={COURSE_LAYOUT}>
      <div className={COURSE_HEADER}>
        <div className="mt-2.5 mb-3.5 text-large leading-none sm:text-display">
          <Bar className="h-lh w-64 max-w-full" />
        </div>
        <div className={LEAD}>
          <Line type="" width="w-full" />
          <Line type="" width="w-[97%]" />
          <Line type="" width="w-[92%]" />
          <div className="sm:hidden">
            <Text type="" widths={["w-full", "w-[95%]", "w-1/2"]} />
          </div>
        </div>
      </div>
      <div className={COURSE_ABOUT}>
        <AsideHeading />
        <Line type="text-subhead" width="w-72" />
      </div>
      <Bar className={`h-9 w-60 sm:h-10 ${COURSE_START}`} />
      <div className={COURSE_ASIDE}>
        <AsideHeading />
        <div className="flex gap-2">
          <Buttons widths={["w-20 lg:w-auto lg:flex-1", "w-16 lg:w-auto lg:flex-1"]} />
        </div>
        <div className="mt-2 flex w-full flex-wrap items-center gap-2 lg:mt-8">
          <div className="mr-1 basis-full sm:basis-auto lg:basis-full">
            <Line type="text-footnote lg:text-title3" width="w-20 lg:w-32" />
          </div>
          <Buttons widths={["w-16 lg:w-full", "w-36 lg:w-full"]} />
        </div>
      </div>
      <div className={COURSE_LECTURES}>
        <div className="mb-4">
          <Line type="text-title3" width="w-20" />
        </div>
        <div className="divide-y divide-rule border-y border-rule">
          {["w-20", "w-24"].map((width) => (
            <div className="flex h-17 flex-col justify-center px-2 sm:px-3" key={width}>
              <Line type="text-body" width={width} />
              <Line type="text-footnote" width="w-36" />
            </div>
          ))}
          {["w-3/5", "w-1/2", "w-2/3", "w-2/5"].map((width) => (
            <div className="flex h-26 items-center gap-6 px-2 sm:h-15 sm:px-3" key={width}>
              <Bar className="h-4 w-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <Line type="text-body" width={`w-full sm:${width}`} />
              </div>
              <Bar className="h-4 w-10 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  </Frame>
);

/** The programs and the legal documents: a large title, then groups of rows. */
const List = () => (
  <Frame className={`${PAGE_FRAME} py-6 sm:pb-10 lg:pt-12`}>
    <div className="text-large leading-[1.12] sm:text-display">
      <Line type="" width="w-[34rem]" />
      <div className="sm:hidden">
        <Line type="" width="w-3/5" />
      </div>
    </div>
    <div className="mt-9 space-y-11">
      {[
        ["w-36", "w-48", "w-44"],
        ["w-52", "w-40", "w-56", "w-32", "w-48"],
      ].map((rows) => (
        <div key={rows.length}>
          <div className="mb-3">
            <Line type="text-title3" width="w-40" />
          </div>
          <div className="divide-y divide-rule border-y border-rule">
            {rows.map((width) => (
              <div className="flex h-24 flex-col justify-center sm:h-18 sm:px-2" key={width}>
                <Line type="text-body" width={width} />
                <Line type="text-footnote" width="w-3/5 sm:w-2/5" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </Frame>
);

/** The back arrow (the margins of `BackButton`) and the crumbs; a lecture has its switcher on the right. */
const Crumbs = ({ children }: { readonly children?: ReactNode }) => (
  <div className="flex items-center gap-3 pt-6 lg:pt-12">
    <div className="flex min-w-0 flex-1 items-center">
      <div className="-my-3 -mr-1.5 -ml-3.5 flex size-11 shrink-0 items-center justify-center">
        <Bar className="size-4.5" />
      </div>
      <Line type="text-subhead" width="w-40" />
    </div>
    {children}
  </div>
);

const TITLE = "text-headline sm:text-title1";

/** The header of `DocPage`: crumbs, title, meta and a button above a rule. */
const DocHeader = () => (
  <div>
    <Crumbs />
    <div className="my-4 sm:mt-5">
      <Line type={TITLE} width="w-72" />
    </div>
    <div className="flex items-center justify-between gap-4 border-b border-rule pb-6">
      <Bar className="h-6 w-32" />
      <Bar className="h-9 w-28 sm:h-10" />
    </div>
  </div>
);

const Contents = () => (
  <div className={DOC_ASIDE}>
    <Text
      type="text-footnote/loose"
      widths={["w-2/5", "w-4/5", "w-[70%]", "w-[90%]", "w-[65%]", "w-3/4", "w-[55%]"]}
    />
  </div>
);

const Prose = () => (
  <div className="mt-7 flex flex-col gap-8">
    <Line type="text-title3" width="w-64" />
    <Text type={PROSE} widths={PARAGRAPH} />
    <Bar className="h-36 rounded-sm border border-rule" />
    <Text type={PROSE} widths={PARAGRAPH} />
  </div>
);

/** Theory, test preparation and legal documents. */
const Document = () => (
  <Frame className={DOC_GRID}>
    <Contents />
    <div className="min-w-0 pb-20">
      <DocHeader />
      <Prose />
    </div>
  </Frame>
);

/** A lecture: the switcher in the crumbs row, a long title, no rule under the header. */
const Lecture = () => (
  <Frame className={DOC_GRID}>
    <Contents />
    <div className="min-w-0 pb-20">
      <Crumbs>
        <Bar className="h-11 w-24 shrink-0 rounded-lg" />
      </Crumbs>
      <div className="my-4 sm:mt-5">
        <Line type={TITLE} width="w-4/5" />
        <div className="sm:hidden">
          <Text type={TITLE} widths={["w-full", "w-1/2"]} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-4">
        <Bar className="h-4 w-32" />
        <Bar className="h-9 w-20 sm:h-10" />
      </div>
      <Prose />
    </div>
  </Frame>
);

/** A syllabus, without contents: the title, the line of facts, the summary next to the hours, the grading. */
const Page = () => (
  <Frame className={PAGE_FRAME}>
    <div className="pb-20">
      <Crumbs />
      <div className="my-4 sm:mt-5">
        <Line type="text-title1 sm:text-large" width="w-72 sm:w-120" />
      </div>
      <div className="flex min-h-8 flex-wrap items-center gap-x-5 gap-y-2">
        <Bar className="h-6 w-32" />
        <Bar className="h-4 w-32" />
        <Bar className="h-4 w-44 sm:ml-auto" />
      </div>
      <div className="mt-5 grid items-start gap-x-14 gap-y-6 border-b border-rule pb-7 lg:grid-cols-[7fr_5fr]">
        <Text type="text-body" widths={["w-full", "w-[96%]", "w-3/5"]} />
        <Bar className="h-14" />
      </div>
      <div className="mt-14 mb-5">
        <Line type="text-title2" width="w-28" />
      </div>
      <Bar className="h-96 rounded-xl" />
    </div>
  </Frame>
);

const SKELETONS: Readonly<Record<SkeletonKind, () => ReactNode>> = {
  course: Course,
  document: Document,
  home: Home,
  lecture: Lecture,
  list: List,
  page: Page,
};

export const PageSkeleton = ({ kind }: { readonly kind: SkeletonKind }) => {
  const Skeleton = SKELETONS[kind];
  return <Skeleton />;
};
