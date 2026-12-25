import { useLocation } from "react-router";

import { LEGAL_CRUMB, LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_SHORT, PUD_TITLE } from "#web/domain/pud.ts";

import { NavMenu } from "./nav-menu.tsx";

/** `section` ends with a slash; the address may come without it. */
const isIn = (section: string, pathname: string): boolean => `${pathname}/`.startsWith(section);

export const DocsMenu = () => {
  const { pathname } = useLocation();
  const isPud = isIn(paths.pudList(), pathname);
  const isLegal = isIn(paths.legal(), pathname);
  return (
    <NavMenu
      isActive={isPud || isLegal}
      items={[
        {
          caption: "Формула оценки и элементы контроля",
          id: "pud",
          isCurrent: isPud,
          title: PUD_TITLE,
          to: paths.pudList(),
        },
        {
          caption: "ПОПАТКУС, стипендии, перевод и другие положения",
          id: "legal",
          isCurrent: isLegal,
          title: LEGAL_TITLE,
          to: paths.legal(),
        },
      ]}
      label={isPud ? PUD_SHORT : LEGAL_CRUMB}
    />
  );
};
