import { useEffect } from "react";
import { createPath, NavigationType, useBlocker } from "react-router";

import { isContestsPath, isOtherPage } from "#web/domain/paths.ts";

import { didOpenUpdated, useHasUpdate } from "./sw-registration.ts";

export const useUpdateOnNavigation = (): void => {
  const hasUpdate = useHasUpdate();
  const blocker = useBlocker(
    ({ currentLocation, historyAction, nextLocation }) =>
      hasUpdate &&
      navigator.onLine &&
      historyAction !== NavigationType.Pop &&
      !isContestsPath(currentLocation.pathname) &&
      isOtherPage(currentLocation.pathname, nextLocation.pathname),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") {
      return;
    }
    void (async () => {
      if (!(await didOpenUpdated(createPath(blocker.location)))) {
        blocker.proceed();
      }
    })();
  }, [blocker]);
};
