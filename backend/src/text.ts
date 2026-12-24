/** True for a string with at least one character: the explicit form of a truthiness check. */
export function isNonEmpty(value: null | string | undefined): value is string {
  return (value ?? "") !== "";
}
