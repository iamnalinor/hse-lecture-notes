/** The id a `#hash` points to; a malformed escape (`#%E0`) is taken literally instead of throwing. */
export const hashTarget = (hash: string): string => {
  const raw = hash.replace(/^#/u, "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};
