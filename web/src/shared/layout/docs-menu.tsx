import { useLocation } from "react-router";

import { LEGAL_CRUMB, LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE } from "#web/domain/pud.ts";

import { NavMenu } from "./nav-menu.tsx";

export const DocsMenu = () => {
  const { pathname } = useLocation();
  const isPud = pathname.startsWith("/programs/");
  const isLegalDoc = pathname.startsWith("/legal/") && pathname !== paths.legal();
  return (
    <NavMenu
      isActive={isPud || pathname.startsWith("/legal/")}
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
          isCurrent: isLegalDoc,
          title: LEGAL_TITLE,
          to: paths.legalList(),
        },
      ]}
      label={LEGAL_CRUMB}
    />
  );
};
