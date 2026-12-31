import { Fragment } from "react";

import { markdownHints } from "#web/domain/markdown-hints.ts";
import { currentMarkdownUrl } from "#web/domain/paths.ts";
import { routeOf } from "#web/domain/seo.ts";

/**
Agents that drive a browser read the accessibility tree: `display: none` and `aria-hidden` would hide the link
from them, so it is hidden from sight only. Screen readers do read it, but Tab skips it.
*/
export const MarkdownHint = ({ pathname }: { readonly pathname: string }) => {
  const { about, links } = markdownHints(routeOf(pathname));
  return (
    <p className="sr-only">
      {about}
      {links.map(({ label, route }) => {
        const href = currentMarkdownUrl("", import.meta.env.BASE_URL, route);
        return (
          <Fragment key={route}>
            {" "}
            <a href={href} tabIndex={-1}>
              {`${label}: ${href}`}
            </a>
          </Fragment>
        );
      })}
    </p>
  );
};
