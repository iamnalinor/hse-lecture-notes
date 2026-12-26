import { useNavigation } from "react-router";

import { sitePathname } from "#web/shared/site-pathname.ts";

/** Where a clicked link leads while the page is loading; comparable with `useLocation().pathname`. */
export const usePendingPathname = (): string | undefined => {
  const { location } = useNavigation();
  return location === undefined ? undefined : sitePathname(location.pathname);
};
