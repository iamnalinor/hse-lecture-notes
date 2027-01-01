import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { pageSeoQuery } from "#web/api/queries.ts";
import { currentMarkdownUrl } from "#web/domain/paths.ts";
import { pageUrl, routeOf, type SitePage } from "#web/domain/seo.ts";

type PageMetadata = Pick<SitePage, "created" | "keywords" | "modified">;

const ensureTag = <K extends "link" | "meta">(
  selector: string,
  tag: K,
  attrs: Record<string, string>,
): HTMLElementTagNameMap[K] => {
  const existing = document.querySelector<HTMLElementTagNameMap[K]>(selector);
  if (existing !== null) {
    return existing;
  }
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    created.setAttribute(name, value);
  }
  document.head.append(created);
  return created;
};

const setMeta = (attribute: "name" | "property", key: string, value: string | undefined): void => {
  const selector = `meta[${attribute}="${key}"]`;
  if (value === undefined) {
    document.querySelector(selector)?.remove();
  } else {
    ensureTag(selector, "meta", { [attribute]: key }).content = value;
  }
};

const setSearchMetadata = ({ created, keywords, modified }: PageMetadata = {}): void => {
  setMeta("name", "article:published_time", created);
  setMeta("property", "article:published_time", created);
  setMeta("property", "article:modified_time", modified);
  setMeta(
    "name",
    "keywords",
    keywords === undefined || keywords.length === 0 ? undefined : keywords.join(", "),
  );
};

const CANONICAL_LINK = 'link[rel="canonical"]';
const OG_URL = 'meta[property="og:url"]';
const MARKDOWN_LINK = 'link[rel="alternate"][type="text/markdown"]';

export const setErrorPageHead = (): void => {
  setSearchMetadata();
  document.querySelector(CANONICAL_LINK)?.remove();
  document.querySelector(MARKDOWN_LINK)?.remove();
  setMeta("property", "og:url", undefined);
  setMeta("name", "robots", "noindex");
};

const createAddressTags = (): void => {
  ensureTag(CANONICAL_LINK, "link", { rel: "canonical" });
  ensureTag(OG_URL, "meta", { property: "og:url" });
  ensureTag(MARKDOWN_LINK, "link", { rel: "alternate", type: "text/markdown" });
};

const setAddress = (route: string): void => {
  const url = pageUrl(route);
  document.querySelector(CANONICAL_LINK)?.setAttribute("href", url);
  document
    .querySelector(MARKDOWN_LINK)
    ?.setAttribute(
      "href",
      currentMarkdownUrl(globalThis.location.origin, import.meta.env.BASE_URL, route),
    );
  document.querySelector(OG_URL)?.setAttribute("content", url);
};

/**
Keeps the address, the link to the Markdown version, dates and keywords of the open page in the head. Page shells carry
these tags (`spa-fallback.ts`), but the service worker can return the home shell, and in-app links
reuse the current shell.
Also clears `noindex` left over from `404.html` and creates the canonical tags after navigating out
of a not-found page.
*/
export const usePageHead = (pathname: string): void => {
  const { data: index } = useQuery(pageSeoQuery);
  useEffect(() => {
    const route = routeOf(pathname);
    const canonical = document.querySelector(CANONICAL_LINK);
    const seo = index?.[route];
    if (index !== undefined || canonical?.getAttribute("href") !== pageUrl(route)) {
      setSearchMetadata(seo);
    }

    const noindex = document.querySelector('meta[name="robots"][content="noindex"]');
    if (noindex !== null) {
      noindex.remove();
      createAddressTags();
    }
    setAddress(route);
  }, [index, pathname]);
};
