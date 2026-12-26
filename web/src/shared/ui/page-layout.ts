/** Containers that a page shares with its loading skeleton (`page-skeleton.tsx`), so that nothing moves. */

export const PAGE_FRAME = "mx-auto max-w-page px-4 sm:px-8";

/** A test preparation has no contents on the side: one column of a readable width. */
export const PREP_COLUMN = "mx-auto min-w-0 max-w-[55.5rem]";

/** A document with contents on the side; `.ai-grid` and `.ai-toc` fold it when the reader is narrow. */
export const DOC_GRID =
  "ai-grid mx-auto grid max-w-page gap-14 px-4 min-[1100px]:grid-cols-[17rem_minmax(0,1fr)] sm:px-8";

export const DOC_ASIDE =
  "ai-toc sticky top-6 hidden max-h-[calc(100vh-3rem)] self-start overflow-y-auto pt-14 min-[1100px]:block";

export const HOME_INTRO =
  "grid items-center gap-6 pt-8 pb-10 sm:pt-12 sm:pb-16 lg:@min-[1008px]/reader:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:@min-[1008px]/reader:gap-16 lg:@min-[1008px]/reader:pt-19 lg:@min-[1008px]/reader:pb-0";

/** The box of the sample page next to the introduction: it sets the height of the introduction on a desktop. */
export const HOME_SHEET = "relative hidden min-h-102 pt-2 pb-30 lg:@min-[1008px]/reader:block";

export const HOME_COURSES =
  "@container border-transparent pb-10 sm:border-t sm:py-16 lg:@min-[1008px]/reader:pt-0";

/** Two in a row on a tablet, the fifth across; on a desktop three courses above two wider ones. */
export const COURSE_CARDS =
  "grid gap-5 @min-[40rem]:grid-cols-6 @min-[40rem]:*:col-span-3 @min-[40rem]:*:last:col-span-6 @min-[60rem]:*:col-span-2 @min-[60rem]:*:nth-[n+4]:col-span-3";

/**
The link tiles under the courses: two in a row on phones, three and then two from 44rem. At that width the header is
48rem wide (`chat-controls.css`) and shows its ejudge button: the button and the tile come and go together.
*/
export const RESOURCE_TILES =
  "mt-5 grid grid-cols-2 gap-3 @min-[44rem]:grid-cols-6 @min-[44rem]:gap-5 @min-[44rem]:*:col-span-2 @min-[44rem]:*:nth-[n+4]:col-span-3";
export const RESOURCE_TILE = "min-h-23.5 @min-[44rem]:min-h-31";
export const JUDGE_TILE = "@max-[44rem]:hidden";

/**
A course page. A phone and a tablet have one flow, in the order of the markup. From `lg` it is two columns: on the left the
header, the button and the lectures, on the right the course, its materials, the preps and the sources. The
rows let the columns run independently: the header spans the row of the short «О курсе», and what the right
column has beyond the button goes to the last, `1fr` row. The order of the markup, and so of the focus, fits
both, except for the sources: they close the page in one flow and the column in the other, so there are two
of them, one of which is always hidden.
*/
export const COURSE_LAYOUT =
  "flex flex-wrap items-start gap-2 pt-10 pb-20 lg:grid lg:grid-cols-[minmax(0,1fr)_19.5rem] lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-12 lg:gap-y-0 lg:pt-14 xl:gap-x-16";
export const COURSE_HEADER = "w-full lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:pb-6";
export const COURSE_ABOUT = "mt-3.5 mb-4 w-full lg:col-start-2 lg:row-start-1 lg:mt-2.5 lg:mb-0";
export const COURSE_START = "lg:col-start-1 lg:row-start-3 lg:justify-self-start";
export const COURSE_ASIDE = "max-lg:contents lg:col-start-2 lg:row-span-3 lg:row-start-2 lg:pt-8";
export const COURSE_LECTURES = "w-full min-w-0 pt-10 lg:col-start-1 lg:row-start-4 lg:pt-12";
