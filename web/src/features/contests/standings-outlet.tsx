import { CONTEST_ROUTE_PATTERNS, useAccountUser } from "@iamnalinor/better-judge/ui";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { matchPath, UNSAFE_LocationContext, useOutlet } from "react-router";

import { paths } from "#web/domain/paths.ts";

import { contestIdOf } from "./header-controls.tsx";

const STANDINGS_PATH = `${paths.contests()}${CONTEST_ROUTE_PATTERNS.standings}`;

type Screen = {
  readonly location: React.ContextType<typeof UNSAFE_LocationContext>;
  readonly outlet: ReactNode;
  readonly user: ReturnType<typeof useAccountUser>;
};

const isSafeSource = (source: Screen, destination: Screen) => {
  const previous = source.location.location.pathname;
  const next = destination.location.location.pathname;
  return (
    source.user !== undefined &&
    source.user === destination.user &&
    (previous.replace(/\/$/u, "") === paths.contests().slice(0, -1) ||
      contestIdOf(previous) === contestIdOf(next))
  );
};

const useReleaseSource = (
  frame: RefObject<HTMLDivElement | null>,
  release: (() => void) | undefined,
) => {
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null || release === undefined) {
      return;
    }
    const check = () => {
      if (element.isConnected && element.querySelector("[data-standings-grace]") === null) {
        release();
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(element, { childList: true, subtree: true });
    queueMicrotask(check);
    return () => {
      observer.disconnect();
    };
  }, [frame, release]);
};

const useSourceScreen = (current: Screen, isStandings: boolean) => {
  const { location, outlet, user } = current;
  const [source, setSource] = useState<null | Screen>(null);
  if (
    !isStandings &&
    (source?.location !== location || source.outlet !== outlet || source.user !== user)
  ) {
    setSource(current);
  }
  const previous = isStandings && source !== null && isSafeSource(source, current) ? source : null;
  const release = useCallback(() => {
    setSource((saved) => (saved === previous ? null : saved));
  }, [previous]);
  return { previous, release };
};

const useHasNavigated = (locationKey: string): boolean => {
  const [entryKey] = useState(locationKey);
  const [hasNavigated, setHasNavigated] = useState(false);
  if (!hasNavigated && locationKey !== entryKey) {
    setHasNavigated(true);
  }
  return hasNavigated;
};

export const StandingsOutlet = () => {
  const location = useContext(UNSAFE_LocationContext);
  const user = useAccountUser();
  const outlet = useOutlet();
  const current = useMemo(() => ({ location, outlet, user }), [location, outlet, user]);
  const hasNavigated = useHasNavigated(location.location.key);
  const isStandings = matchPath(STANDINGS_PATH, location.location.pathname) !== null;
  const { previous, release } = useSourceScreen(current, isStandings);
  const displayed = isStandings ? previous : current;
  const destination = useOutlet(previous !== null);
  const frameRef = useRef<HTMLDivElement>(null);
  useReleaseSource(frameRef, previous === null ? undefined : release);

  // Preserve the source's mounted outlet and location while the destination requests run.
  return (
    <>
      {displayed !== null && (
        <UNSAFE_LocationContext value={displayed.location}>
          <div className="contents" inert={isStandings}>
            {displayed.outlet}
          </div>
        </UNSAFE_LocationContext>
      )}
      {isStandings && (
        <div
          className="contents"
          data-standings-navigation={hasNavigated ? "" : undefined}
          ref={frameRef}
        >
          {destination}
        </div>
      )}
    </>
  );
};
