const months = [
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

const moscowOffsetMs = 3 * 60 * 60 * 1000;

export function parseMoscowDeadline(label: string): null | number {
  const match = /^(\d{1,2}) (\p{L}+) (\d{4}) ((?:[01]\d|2[0-3]):[0-5]\d) MSK$/iu.exec(label);
  if (match === null) {
    return null;
  }
  const [, day = "", month = "", year, time] = match;
  const monthNumber = months.indexOf(month.toLowerCase()) + 1;
  if (monthNumber === 0) {
    return null;
  }
  // The source explicitly labels current course dates MSK (UTC+03:00).
  const at = Date.parse(
    `${year}-${String(monthNumber).padStart(2, "0")}-${day.padStart(2, "0")}T${time}:00+03:00`,
  );
  return new Date(at + moscowOffsetMs).getUTCDate() === Number(day) ? at : null;
}
