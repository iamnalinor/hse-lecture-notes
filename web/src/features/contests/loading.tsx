import { ContestScreenSkeleton } from "@iamnalinor/better-judge/ui/skeletons";
import { useLocation } from "react-router";

import { CONTESTS_SEGMENT } from "#web/domain/paths.ts";

import "./contests.css";
import { hasSavedAccount } from "./saved-sessions.ts";

export const ScreenSkeleton = ({ pathname }: { readonly pathname?: string }) => {
  const location = useLocation();
  return (
    <ContestScreenSkeleton
      basePath={`/${CONTESTS_SEGMENT}`}
      hasSavedAccount={hasSavedAccount()}
      pathname={pathname ?? location.pathname}
    />
  );
};
