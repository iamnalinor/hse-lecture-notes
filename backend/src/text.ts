/** The characters of a string by code point, so a surrogate pair stays whole. */
export function codePoints(text: string): string[] {
  return text.match(/./gsu) ?? [];
}

/** True for a string with at least one character: the explicit form of a truthiness check. */
export function isNonEmpty(value: null | string | undefined): value is string {
  return (value ?? "") !== "";
}
