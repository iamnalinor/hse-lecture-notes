import { hashTarget } from "../../../domain/hash.ts";

export type LinkSpan = {
  readonly end: number;
  readonly kind: "external-link" | "ref";
  readonly label: string;
  readonly target: string;
};

export const isMaterialLink = (target: string): boolean => {
  const [path = "", hash, extra] = target.split("#", 3);
  return (
    extra === undefined &&
    /^\/(?:extra\/[a-z]+|[a-z]+)\/[\w-]+\/?$/u.test(path) &&
    (hash === undefined || /^[\p{L}\p{N}_.:-]+$/u.test(hashTarget(hash)))
  );
};

const externalUrlEnd = (text: string, start: number): number => {
  let depth = 0;
  for (let cursor = start; cursor < text.length; cursor += 1) {
    const ch = text.charAt(cursor);
    if (depth === 0 && /[)\s]/u.test(ch)) {
      return cursor;
    }
    if (/\s/u.test(ch)) {
      return -1;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
    }
  }
  return -1;
};

const matchExternalLink = (text: string, start: number, label: string): LinkSpan | null => {
  const destination = /^\s*https?:\/\//iu.exec(text.slice(start));
  if (destination === null) {
    return null;
  }
  const urlStart = start + destination[0].length - destination[0].trimStart().length;
  const urlEnd = externalUrlEnd(text, start + destination[0].length);
  if (urlEnd === -1) {
    return null;
  }
  const close = /^\s*\)/u.exec(text.slice(urlEnd));
  const target = text.slice(urlStart, urlEnd);
  return close !== null && URL.canParse(target)
    ? { end: urlEnd + close[0].length, kind: "external-link", label, target }
    : null;
};

const matchMaterialRef = (text: string, start: number, label: string): LinkSpan | null => {
  const closeParen = text.indexOf(")", start);
  if (closeParen === -1) {
    return null;
  }
  const href = text.slice(start, closeParen).trim();
  const target = href.startsWith("#") ? href.slice(1) : href;
  if (!href.startsWith("#") && !isMaterialLink(href)) {
    return null;
  }
  return target === "" ? null : { end: closeParen + 1, kind: "ref", label, target };
};

export const mathEnd = (text: string, pos: number): number =>
  text[pos] === "$" ? text.indexOf("$", pos + 1) : -1;

const linkLabelEnd = (text: string, start: number): number => {
  let depth = 0;
  let cursor = start;
  while (cursor < text.length) {
    const math = mathEnd(text, cursor);
    if (math !== -1) {
      cursor = math + 1;
      continue;
    }
    const ch = text[cursor];
    if (ch === "]" && depth === 0) {
      return cursor;
    }
    if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
    }
    cursor += 1;
  }
  return -1;
};

export const matchMdRef = (text: string, pos: number): LinkSpan | null => {
  const closeBracket = linkLabelEnd(text, pos + 1);
  if (closeBracket <= pos + 1 || text[closeBracket + 1] !== "(") {
    return null;
  }
  const label = text.slice(pos + 1, closeBracket);
  const start = closeBracket + 2;
  return matchExternalLink(text, start, label) ?? matchMaterialRef(text, start, label);
};
