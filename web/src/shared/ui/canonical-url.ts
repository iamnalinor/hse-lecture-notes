import { useEffect } from "react";

import { pageUrl, routeOf } from "#web/domain/seo.ts";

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

/**
Keeps the canonical address of the open page in the head. The page shells carry their own
(`spa-fallback.ts`), but the service worker answers every navigation with the home page's shell and
in-app links do not reload it: without this a shared lecture would point to the home page.
Also clears `noindex` left over from `404.html` and creates the canonical tags after navigating out
of a not-found page.
*/
export const useCanonicalUrl = (pathname: string): void => {
  useEffect(() => {
    const url = pageUrl(routeOf(pathname));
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
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", url);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
  }, [pathname]);
};
