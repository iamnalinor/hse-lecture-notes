import { useSyncExternalStore } from "react";

import { todayIso, untilTomorrowMs } from "#web/domain/dates.ts";

const buildDay = todayIso(new Date(import.meta.env.SOURCE_DATE));

/** The next midnight, and the return to a tab whose timers slept through one. */
const subscribe = (onChange: () => void): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (): void => {
    timer = setTimeout(() => {
      onChange();
      wait();
    }, untilTomorrowMs(new Date()));
  };
  wait();
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
};

/** Hydration starts on the day printed in the HTML, then switches to today's timetable and follows the date. */
export const useToday = (): string =>
  useSyncExternalStore(
    subscribe,
    () => todayIso(new Date()),
    () => buildDay,
  );
