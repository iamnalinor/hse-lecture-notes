import { providerError } from "@iamnalinor/better-judge/contract";

import { transportCode, transportMessage } from "../diagnostic-details.ts";

type Failure = Parameters<typeof providerError>[0];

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
  const detail = transportMessage(error);
  return providerError(failure, cause, {
    reason: `${code} on ${url} by ${operation}`,
    uiDiagnostic: `${detail} on ${url} by ${operation}`,
    requestDiagnostic: { resource: url, operation },
  });
};
