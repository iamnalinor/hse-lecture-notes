import { providerError } from "@iamnalinor/better-judge/contract";

import { transportCode, transportMessage } from "../diagnostic-details.ts";

type Failure = Parameters<typeof providerError>[0];
const localDetails = new WeakMap<Error, string>();

export const hseTransportError = (
  failure: Failure,
  {
    cause,
    operation,
    url,
  }: { readonly cause: string; readonly operation: string; readonly url: string },
  error: unknown,
) => {
  const code = transportCode(error);
  const wrapped = providerError(failure, cause, { reason: `${code} on ${url} by ${operation}` });
  const detail = transportMessage(error);
  // Keep the local diagnostic text attached so HsePageError renders the exact R4-04 line.
  localDetails.set(wrapped, `${detail} on ${url} by ${operation}`);
  return wrapped;
};

export const hsePageDiagnostic = (error: unknown): string | undefined =>
  error instanceof Error ? localDetails.get(error) : undefined;
