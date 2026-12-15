import { todayIso } from "#web/domain/dates.ts";

import { useBrowserValue } from "./use-browser-value.ts";

const buildDay = todayIso(new Date(import.meta.env.SOURCE_DATE));

/** Hydration starts on the day printed in the HTML, then switches to today's timetable. */
export const useToday = (): string => useBrowserValue(() => todayIso(new Date()), buildDay);
