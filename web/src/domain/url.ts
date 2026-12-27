/** A reference and its base as a URL; null when the reference cannot be read. */
export const parseUrl = (href: string, base?: string | URL): null | URL => {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
};
