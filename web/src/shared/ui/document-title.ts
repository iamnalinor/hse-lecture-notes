import { useLayoutEffect } from "react";

import { pageTitle, SITE_NAME } from "#web/domain/seo.ts";

/** The tab title of the page; when the page goes away the title falls back to the site's own. */
export const useDocumentTitle = (title?: string, site?: string): void => {
  useLayoutEffect(() => {
    document.title = pageTitle(title, site);
    return () => {
      document.title = SITE_NAME;
    };
  }, [title, site]);
};
