/** Resolves when the promise settles either way: for cleanup whose failure changes nothing. */
export async function settled(promise: Promise<unknown> | undefined): Promise<void> {
  try {
    await promise;
  } catch {
    // Deliberately ignored.
  }
}

/** The body of a failed response for diagnostics; empty when it cannot be read. */
export async function textOrEmpty(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}
