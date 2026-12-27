/** `fetch` rejects with these when no answer arrives: no connection, a blocked request, a timeout. */
const NETWORK_ERRORS: ReadonlySet<string> = new Set(["AbortError", "TimeoutError", "TypeError"]);

export const isNetworkFailure = (error: Error): boolean => NETWORK_ERRORS.has(error.name);

/** The technical reason shown beside the Russian explanation. */
export const failureDetail = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  if (error.name === "ZodError") {
    // The message of a schema error is a page of JSON: its kind says enough.
    return "данные в неизвестном формате";
  }
  return error.message === "" ? error.name : error.message;
};

export const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(failureDetail(error));
