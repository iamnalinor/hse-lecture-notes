import type { PartMark, Range } from "./marks";

import { SheetLayoutError } from "./sheet";

/** Points for the plain problems and for the hard ones («3*»): discrete mathematics weighs them apart. */
export type Tasks = { readonly plain: number; readonly hard: number };

/** What a work of algebra gives, late problems already cut, and the best result of the group it is measured by. */
export type ModuleWork = {
  readonly module: number;
  readonly points: Range;
  readonly best: number;
  /** Not in the teacher's sheet yet, checked or not. */
  readonly isNew?: true;
};

/** A work as it is stored: its share of the element is known only next to the other works. */
export type StoredPart = PartMark & {
  readonly got?: Tasks;
  readonly of?: Tasks;
  readonly work?: ModuleWork;
};

export const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

export function columnOf(headings: readonly string[], heading: RegExp): number {
  const at = headings.findIndex((text) => heading.test(text));
  if (at === -1) {
    throw new SheetLayoutError(`no column ${heading.source}`);
  }
  return at;
}
