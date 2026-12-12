import type { ReactNode } from "react";

import { NavLink } from "react-router";

import { paths } from "#web/domain/paths.ts";

import { signalContestIntent } from "./contest-intent.ts";

/** A link into the contests section that also starts fetching it; the caller sets how it looks. */
export const ContestLink = ({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) => (
  <NavLink
    className={className}
    onFocus={signalContestIntent}
    onPointerEnter={signalContestIntent}
    onTouchStart={signalContestIntent}
    to={paths.contests()}
  >
    {children}
  </NavLink>
);
