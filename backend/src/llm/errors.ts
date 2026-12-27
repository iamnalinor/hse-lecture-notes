/**
What the provider said about a failed request; for server logs only, never shown to users. The error text is left out:
it may quote the student's question.
*/
export type UpstreamDiagnostics = {
  /** Machine-readable fields of the error: `type`, `code`, `param`. */
  readonly error?: Record<string, string>;
  readonly headers?: Record<string, string>;
};

/** A failed model request. `code` ends with `_rate_limited` or `_insufficient_quota` where it applies. */
export class LlmUpstreamError extends Error {
  readonly diagnostics: undefined | UpstreamDiagnostics;

  constructor(
    readonly status: number,
    readonly code: string,
    details: { message: string; diagnostics?: UpstreamDiagnostics },
  ) {
    super(details.message);
    this.diagnostics = details.diagnostics;
  }
}

/** The deployment's model settings cannot serve a request: a missing key, URL or connection. */
export class LlmConfigError extends Error {}

/** The stream ended before the model started responding, so there is nothing to settle. */
export class ResponseEofError extends Error {
  constructor() {
    super("Unexpected EOF before the first response event");
  }
}
