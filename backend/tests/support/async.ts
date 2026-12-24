/**
Turns a plain function into an async one for test doubles of async ports: whatever it returns
or throws arrives as a promise, as from the real implementation.
*/
export function answering<Args extends unknown[], T>(
  answer: (...args: Args) => T,
): (...args: Args) => Promise<Awaited<T>> {
  return async (...args): Promise<Awaited<T>> => await answer(...args);
}

/** What a promise rejected with; a promise that resolves fails the test. */
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a rejection");
}
