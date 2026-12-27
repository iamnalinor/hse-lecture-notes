import { useCallback, useLayoutEffect, useRef } from "react";

/**
One function for the life of the component that calls the latest `handler`: a memoized child or a subscription
does not have to start over because a handler closes over new state. Not for use during render.
*/
export const useStableCallback = <Args extends readonly unknown[], Result>(
  handler: (...args: Args) => Result,
): ((...args: Args) => Result) => {
  const latestRef = useRef(handler);
  useLayoutEffect(() => {
    latestRef.current = handler;
  }, [handler]);
  return useCallback((...args: Args): Result => latestRef.current(...args), []);
};
