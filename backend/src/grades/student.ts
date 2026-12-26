/** The groups of the year, as the student picks them: «261» … «2610». A sheet may write «БПИ261» or «261.0». */
export function normalizeGroup(value: string): null | string {
  const group = value
    .trim()
    .replace(/^БПИ-?/iu, "")
    .replace(/\.0$/u, "");
  return /^26(?:10|[1-9])$/u.test(group) ? group : null;
}

/** One spelling of a full name: case, «ё», kinds of dashes and spaces differ between the sheets. */
export function nameKey(value: string): string {
  return (
    value
      .replaceAll(/\([^()]*\)/gu, " ")
      .toLowerCase()
      .replaceAll("ё", "е")
      .replaceAll(/[‐‑‒–—]/gu, "-")
      .replaceAll("-", " - ")
      .split(/\s/u)
      .filter((word) => word !== "")
      .join(" ")
      // Sheets put a dash or a dot for a patronymic a student does not have.
      .replace(/ (?:[-.] )?[-.]$/u, "")
      .replaceAll(" - ", "-")
  );
}

/** Cyrillic letters, not only Russian ones («і», «ї»), or several such words joined by hyphens. */
const isWord = (word: string): boolean =>
  word.split("-").every((part) => /^\p{Script=Cyrillic}+$/u.test(part));

/** A full name rather than a number, a heading, an empty cell or a surname with initials. */
export function isFullName(key: string): boolean {
  const words = key.split(" ");
  return (
    words.length >= 2 &&
    words.length <= 5 &&
    words.every((word) => isWord(word)) &&
    words[1]?.length !== 1
  );
}

/** The surname and the given name: all that the forms ask for. */
export const shortName = (key: string): string => key.split(" ", 2).join(" ");

/** «примеров афанасий борисович» → «примеров а. б.», the way contest.solutions writes names. */
export function withInitials(key: string): string {
  const [surname = "", ...given] = key.split(" ");
  return [surname, ...given.map((word) => `${word.slice(0, 1)}.`)].join(" ");
}
