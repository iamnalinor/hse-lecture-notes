/** Unwraps a value that an invariant of the caller guarantees; throws when the invariant is broken. */
export function defined<T>(value: null | T | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Invariant violated: value is missing");
  }
  return value;
}
