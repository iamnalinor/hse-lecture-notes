import { findCourse } from "./courses.ts";
import { EXTRA_SCOPE } from "./paths.ts";
import { PREP_IDS } from "./preps.ts";

export type SkeletonKind = "course" | "document" | "home" | "lecture" | "list" | "page";

const COURSE_DOCUMENTS: ReadonlySet<string> = new Set(["program", "theory", ...PREP_IDS]);

/**
The layout a page outside the contests section will have, told by its path alone, before its code and
data arrive: a `document` has contents on the side, a `page` is a document without them.
*/
export const skeletonKind = (pathname: string): SkeletonKind => {
  const [first, second] = pathname.split("/").filter((part) => part !== "");
  if (first === undefined) {
    return "home";
  }
  if (first === EXTRA_SCOPE) {
    return "lecture";
  }
  const isCourse = findCourse(first) !== undefined;
  if (second === undefined) {
    return isCourse ? "course" : "list";
  }
  if (first === "programs") {
    return "page";
  }
  return isCourse && !COURSE_DOCUMENTS.has(second) ? "lecture" : "document";
};
