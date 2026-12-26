import { findCourse } from "./courses.ts";
import { EXTRA_SCOPE, GRADES_SCOPE } from "./paths.ts";
import { PREP_IDS, prepKind } from "./preps.ts";

export type SkeletonKind = "course" | "document" | "home" | "lecture" | "list" | "page" | "prep";

const COURSE_DOCUMENTS: ReadonlySet<string> = new Set(["theory", ...PREP_IDS]);
/** A quiz is a plain document; the other preps are a generator without contents on the side. */
const GENERATOR_PAGES: ReadonlySet<string> = new Set(
  PREP_IDS.filter((id) => prepKind(id) !== "quiz"),
);

const pageKind = (first: string, second: string | undefined): SkeletonKind => {
  const isCourse = findCourse(first) !== undefined;
  if (second === undefined) {
    return isCourse ? "course" : "list";
  }
  if (first === "programs") {
    return "page";
  }
  if (isCourse && GENERATOR_PAGES.has(second)) {
    return "prep";
  }
  return isCourse && !COURSE_DOCUMENTS.has(second) ? "lecture" : "document";
};

/**
The layout a page outside the contests section will have, told by its path alone, before its code and
data arrive: a `document` has contents on the side, a `page` is a document without them, a `prep` starts with
the ticket generator (an archived one is drawn as a `document`, but its path does not say so).
*/
export const skeletonKind = (pathname: string): SkeletonKind => {
  const [first, second, third] = pathname.split("/").filter((part) => part !== "");
  if (first === undefined) {
    return "home";
  }
  if (first === EXTRA_SCOPE) {
    return "lecture";
  }
  if (first === GRADES_SCOPE) {
    return third === undefined ? "list" : "page";
  }
  return pageKind(first, second);
};
