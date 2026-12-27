/** `fetch` rejects with these when no answer arrives: no connection, a blocked request, a timeout. */
const NETWORK_ERRORS: ReadonlySet<string> = new Set(["AbortError", "TimeoutError", "TypeError"]);

export const isNetworkFailure = (error: Error): boolean => NETWORK_ERRORS.has(error.name);

/** How `fetch` says that no answer arrived; any other `TypeError` was thrown by the code of the page. */
const FETCH_GOT_NO_ANSWER =
  /failed to fetch|networkerror when attempting to fetch|load failed|network connection was lost|appears to be offline/iu;

/** A request that got no answer. Unlike `isNetworkFailure` it does not take a `TypeError` of the page itself for one. */
export const isFetchFailure = (error: Error): boolean =>
  error.name === "TypeError" ? FETCH_GOT_NO_ANSWER.test(error.message) : isNetworkFailure(error);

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
