/** The characters of a string by code point, so a surrogate pair stays whole. */
export function codePoints(text: string): string[] {
  return text.match(/./gsu) ?? [];
}

/**
True for a string with at least one character: the explicit form of a truthiness check.
Checks the type too, because a value from outside JSON may not match its declared type.
*/
export function isNonEmpty(value: null | string | undefined): value is string {
  return typeof value === "string" && value !== "";
}
