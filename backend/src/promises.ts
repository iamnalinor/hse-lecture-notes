/** Resolves when the promise settles either way: for cleanup whose failure changes nothing. */
export async function settled(promise: Promise<unknown> | undefined): Promise<void> {
  try {
    await promise;
  } catch {
    // Deliberately ignored.
  }
}
