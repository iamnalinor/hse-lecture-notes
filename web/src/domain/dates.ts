const ISO_DATE = /^\d{4}-(\d{2})-(\d{2})/;

/** `2026-10-14` → `14.10` */
export const shortDate = (iso: string): string => {
  const match = ISO_DATE.exec(iso);
  return match === null ? iso : `${match[2] ?? ""}.${match[1] ?? ""}`;
};

/** Genitive, as in a date: «23 октября». */
export const MONTHS: readonly string[] = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

/** `2026-10-23` → `23 октября` */
export const dayMonth = (iso: string): string => {
  const match = ISO_DATE.exec(iso);
  const month = MONTHS[Number(match?.[1]) - 1];
  return match === null || month === undefined ? iso : `${Number(match[2])} ${month}`;
};

const DAY_MS = 86_400_000;

/** `2026-11-02`, −14 → `2026-10-19`: calendar arithmetic on ISO days, no time zone involved. Not a date → as is. */
export const addDays = (iso: string, days: number): string => {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? iso : new Date(time + days * DAY_MS).toISOString().slice(0, 10);
};

/** The Monday of the ISO day's week: `2026-11-20` (Fri) → `2026-11-16`. Not a date → as is. */
export const weekStart = (iso: string): string => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return iso;
  }
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  return addDays(iso, -weekday);
};

const MOSCOW_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" });

/** Today in Moscow, where lectures and tests take place, wherever the reader is: `2026-10-25`. */
export const todayIso = (now: Date): string => MOSCOW_DAY.format(now);

/** Moscow keeps UTC+3 all year round. */
const MOSCOW_OFFSET_MS = DAY_MS / 8;

/** How long until `todayIso` changes. */
export const untilTomorrowMs = (now: Date): number =>
  DAY_MS - ((now.getTime() + MOSCOW_OFFSET_MS) % DAY_MS);
