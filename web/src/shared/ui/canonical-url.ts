import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { pageSeoQuery } from "#web/api/queries.ts";
import { isContestPath } from "#web/domain/paths.ts";
import { pageUrl, routeOf, SITE_NAME, type SitePage } from "#web/domain/seo.ts";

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

export const setErrorPageHead = (): void => {
  setSearchMetadata();
  document.querySelector('link[rel="canonical"]')?.remove();
  setMeta("property", "og:url", undefined);
  setMeta("name", "robots", "noindex");
};

const syncHead = (
  pathname: string,
  index: Readonly<Record<string, PageMetadata>> | undefined,
): void => {
  const route = routeOf(pathname);
  const url = pageUrl(route);
  const canonical = document.querySelector('link[rel="canonical"]');
  const seo = index?.[route];
  if (index !== undefined || canonical?.getAttribute("href") !== url) {
    setSearchMetadata(seo);
  }

  const noindex = document.querySelector('meta[name="robots"][content="noindex"]');
  if (noindex !== null) {
    noindex.remove();
    ensureTag('link[rel="canonical"]', "link", { rel: "canonical" }).setAttribute("href", url);
    ensureTag('meta[property="og:url"]', "meta", { property: "og:url" }).setAttribute(
      "content",
      url,
    );
    return;
  }
  canonical?.setAttribute("href", url);
  document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
};

/** Sessions and solutions are private: the contests section is neither indexed nor given a canonical address. */
const useContestHead = (isContests: boolean): void => {
  useEffect(() => {
    if (!isContests) {
      return;
    }
    setErrorPageHead();
    document.title = `Контесты — ${SITE_NAME}`;
    return () => {
      document.title = SITE_NAME;
    };
  }, [isContests]);
};

/**
Keeps the address, dates and keywords of the open page in the head. Page shells carry
these tags (`spa-fallback.ts`), but the service worker can return the home shell, and in-app links
reuse the current shell.
Also clears `noindex` left over from `404.html` and creates the canonical tags after navigating out
of a not-found page.
*/
export const usePageHead = (pathname: string): void => {
  const { data: index } = useQuery(pageSeoQuery);
  const isContests = isContestPath(pathname);
  useContestHead(isContests);
  useEffect(() => {
    if (!isContests) {
      syncHead(pathname, index);
    }
  }, [index, isContests, pathname]);
};
