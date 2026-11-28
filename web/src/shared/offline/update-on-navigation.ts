import { useEffect } from "react";
import { createPath, NavigationType, useBlocker } from "react-router";

import { isOtherPage } from "#web/domain/paths.ts";

import { didOpenUpdated, useHasUpdate } from "./sw-registration.ts";

/** With an update available, load the new version on the next online navigation.
History traversal and same-page anchors keep the current version. */
export const useUpdateOnNavigation = (): void => {
  const hasUpdate = useHasUpdate();
  const blocker = useBlocker(
    ({ currentLocation, historyAction, nextLocation }) =>
      hasUpdate &&
      navigator.onLine &&
      historyAction !== NavigationType.Pop &&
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
