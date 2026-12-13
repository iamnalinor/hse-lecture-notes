/** A set of change listeners for a module-level store read with `useSyncExternalStore`. */
export const createListeners = (): {
  emit: () => void;
  subscribe: (listener: () => void) => () => void;
} => {
  const listeners = new Set<() => void>();
  return {
    emit: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
