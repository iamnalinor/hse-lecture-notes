/** An object of a provider's response before its fields are checked. */
export type Raw = Record<string, unknown>;

export const object = (v: unknown): null | Raw =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null;
