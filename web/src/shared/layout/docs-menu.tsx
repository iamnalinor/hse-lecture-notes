import { useLocation } from "react-router";

import { LEGAL_CRUMB, LEGAL_TITLE } from "#web/domain/legal.ts";
import { isInSection, paths } from "#web/domain/paths.ts";
import { PUD_SHORT, PUD_TITLE } from "#web/domain/pud.ts";

import { NavMenu } from "./nav-menu.tsx";

export const DocsMenu = () => {
  const { pathname } = useLocation();
  const isPud = isInSection(paths.pudList(), pathname);
  const isLegal = isInSection(paths.legal(), pathname);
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
