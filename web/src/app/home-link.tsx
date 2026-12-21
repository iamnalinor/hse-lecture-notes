import { Link } from "react-router";

import { paths } from "#web/domain/paths.ts";

/** The way out of a page that did not open: the 404 and the error page. */
export const HomeLink = () => (
  <Link
    className="inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-subhead font-semibold text-paper no-underline motion-safe:transition-colors motion-safe:active:scale-97"
    data-notes-not-found-action=""
    to={paths.home()}
  >
    На главную
  </Link>
);
