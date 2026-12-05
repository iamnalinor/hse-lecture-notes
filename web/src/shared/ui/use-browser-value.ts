import { useSyncExternalStore } from "react";

const noop = (): void => undefined;
const subscribe = () => noop;

/** Browser-only inputs start at the build snapshot until hydration completes. */
export const useBrowserValue = <T>(read: () => T, initial: T): T =>
  useSyncExternalStore(subscribe, read, () => initial);
