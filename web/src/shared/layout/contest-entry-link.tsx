import { Link, type LinkProps, useNavigate } from "react-router";

import { paths } from "#web/domain/paths.ts";

/**
Commit the contest loading screen with the address when leaving a notes page. The link itself loads nothing
of Better Judge: the section's code starts loading once the reader is in it.
*/
export const ContestEntryLink = (props: Omit<LinkProps, "onClick" | "target" | "to">) => {
  const navigate = useNavigate();
  const to = paths.contests();
  return (
    <Link
      {...props}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        void navigate(to, { flushSync: true });
      }}
      to={to}
    />
  );
};
