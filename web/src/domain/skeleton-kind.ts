import { findCourse } from "./courses.ts";
import { EXTRA_SCOPE, GRADES_SCOPE } from "./paths.ts";
import { PREP_IDS } from "./preps.ts";

export type SkeletonKind = "course" | "document" | "home" | "lecture" | "list" | "page";

const COURSE_DOCUMENTS: ReadonlySet<string> = new Set(["theory", ...PREP_IDS]);

const pageKind = (first: string, second: string | undefined): SkeletonKind => {
  const isCourse = findCourse(first) !== undefined;
  if (second === undefined) {
    return isCourse ? "course" : "list";
  }
  if (first === "programs") {
    return "page";
  }
  return isCourse && !COURSE_DOCUMENTS.has(second) ? "lecture" : "document";
};

/**
The layout a page outside the contests section will have, told by its path alone, before its code and
data arrive: a `document` has contents on the side, a `page` is a document without them.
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
