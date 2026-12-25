import { z } from "zod";

/**
`from`…`to`: the module with its session (the current-module highlight); `study_to`: the last teaching day;
`weeks`: teaching days (`from`…`study_to` without the breaks) / 7, to 0.1 — the module's length for hours per week.
*/
export const ModuleSpanSchema = z.object({
  from: z.string(),
  module: z.number(),
  study_to: z.string(),
  to: z.string(),
  weeks: z.number().positive(),
});
export type ModuleDates = z.infer<typeof ModuleSpanSchema>;

export type ModuleNow = {
  /** Classes or the session go on today; false in the holidays and outside the academic year. */
  readonly isUnderWay: boolean;
  readonly span: ModuleDates;
};

/**
The module the site is in today, one rule for every page: the last one that has begun, so the holidays belong to the
module before them; before September the first one. `undefined` when the plan knows no dates.
*/
export const moduleNow = (spans: readonly ModuleDates[], today: string): ModuleNow | undefined => {
  const ordered = spans.toSorted((a, b) => a.from.localeCompare(b.from));
  const span = ordered.findLast(({ from }) => from <= today) ?? ordered[0];
  return span === undefined
    ? undefined
    : { isUnderWay: span.from <= today && today <= span.to, span };
};
