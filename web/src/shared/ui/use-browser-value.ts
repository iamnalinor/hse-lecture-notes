import { useSyncExternalStore } from "react";

const noop = (): void => undefined;
const subscribe = () => noop;

/** Use the build snapshot during hydration and read the browser on subsequent renders. This hook does not subscribe to changes. */
export const useBrowserValue = <T>(read: () => T, initial: T): T =>
  useSyncExternalStore(subscribe, read, () => initial);
