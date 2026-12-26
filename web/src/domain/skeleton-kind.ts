import type { PrepEntry } from "./schemas.ts";

import { findCourse } from "./courses.ts";
import { EXTRA_SCOPE, GRADES_SCOPE } from "./paths.ts";
import { isListed, prepKind } from "./preps.ts";

export type SkeletonKind =
  | "course"
  | "document"
  | "home"
  | "lecture"
  | "list"
  | "page"
  | "prep"
  | "prep-tabs";

/** A page inside a course. A quiz and an archived prep are documents with contents; only colloquiums and exams have lists of theory, and so tabs. */
const courseSkeleton = (id: string, preps: readonly PrepEntry[]): SkeletonKind => {
  const kind = prepKind(id);
  if (kind === undefined) {
    return id === "theory" ? "document" : "lecture";
  }
  const isArchived = preps.some((prep) => prep.id === id && !isListed(prep));
  if (kind === "quiz" || isArchived) {
    return "document";
  }
  return kind === "kr" ? "prep" : "prep-tabs";
};

type Preps = Readonly<Record<string, readonly PrepEntry[]>>;

const pageKind = (first: string, second: string | undefined, preps: Preps): SkeletonKind => {
  const isCourse = findCourse(first) !== undefined;
  if (second === undefined) {
    return isCourse ? "course" : "list";
  }
  if (first === "programs") {
    return "page";
  }
  return isCourse ? courseSkeleton(second, preps[first] ?? []) : "document";
};

/**
The layout a page outside the contests section will have, told before its code and data arrive by its path and, once
the catalog is here, the preps of its course: a `document` has contents on the side, a `page` is a document without
them, a `prep` starts with the variant generator.
*/
export const skeletonKind = (pathname: string, preps: Preps = {}): SkeletonKind => {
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
  return pageKind(first, second, preps);
};
