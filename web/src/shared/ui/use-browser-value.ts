import { useSyncExternalStore } from "react";

const noop = (): void => undefined;
const subscribe = () => noop;

/** Use the build snapshot during hydration and read the browser on subsequent renders. This hook does not subscribe to changes. */
export const useBrowserValue = <T, U = T>(read: () => T, initial: U): T | U =>
  useSyncExternalStore<T | U>(subscribe, read, () => initial);
