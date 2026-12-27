/** Resolves when the promise settles either way: for cleanup whose failure changes nothing. */
export async function settled(promise: Promise<unknown> | undefined): Promise<void> {
  try {
    await promise;
  } catch {
    // Deliberately ignored.
  }
}

/** Resolves with the result of `execute`, or rejects as soon as the signal fires: the work itself may never settle. */
export async function orAborted<T>(signal: AbortSignal, execute: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onAbort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      // The abort reason is passed on unchanged, whatever it is.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    // The cancellation is watched first: `execute` may abort the signal and settle at once, and then it has lost.
    return await Promise.race([cancelled, execute()]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
