import {
  type AccountAccess,
  isProviderError,
  type Transport,
} from "@iamnalinor/better-judge/contract";
import { createEjudgeProvider } from "@iamnalinor/better-judge/provider-ejudge";

import { browserMessage, transportMessage } from "./diagnostic-details.ts";
import { retryAfterAt } from "./retry-after.ts";

type RequestDiagnostic = {
  readonly action?: string;
  readonly request: Parameters<Transport["send"]>[0];
  failure?: string;
  retryAt?: number | undefined;
  status?: number;
};

const judgeMessage = (error: unknown, diagnostic?: RequestDiagnostic): string => {
  const { request, status } = diagnostic ?? {};
  if (!isProviderError(error)) {
    return browserMessage(error, request);
  }
  if (error.userMessage !== undefined) {
    return browserMessage(error.userMessage, request);
  }
  if (error.cause === "invalid reply") {
    return "Некорректный ответ eJudge";
  }
  // HTTP already has its own field in the restore summary.
  return status !== undefined && error.message === `${error.kind} (HTTP ${String(status)})`
    ? error.kind
    : transportMessage(error, request);
};

const RESTORE_ACTIONS = new Set([
  "user-contests-json",
  "enter-contest-json",
  "contest-status-json",
]);

const requestAction = ({
  body,
}: Parameters<Transport["send"]>[0]): Pick<RequestDiagnostic, "action"> => {
  const action = body instanceof URLSearchParams ? body.get("action") : null;
  return action !== null && RESTORE_ACTIONS.has(action) ? { action } : {};
};

const restoreSummary = (
  error: unknown,
  request: RequestDiagnostic | undefined,
  deadline?: string,
): string => {
  const { action, failure, status } = request ?? {};
  const url = request?.request.url;
  const reason =
    deadline ??
    failure ??
    (status === undefined ? judgeMessage(error, request) : `HTTP ${String(status)}`);
  const at = url === undefined ? "" : ` on ${url}`;
  const by = action === undefined ? "" : ` by ${action}`;
  return `${reason}${at}${by}`;
};

const providerRetryAt = (error: unknown): number | undefined =>
  isProviderError(error) ? error.retryAt : undefined;

/** Preserve transport diagnostics across the provider's error normalization, scoped to account restore. */
export const createProviderWithRestoreDiagnostics = (
  options: Parameters<typeof createEjudgeProvider>[0],
) => {
  type Attempt = { request?: RequestDiagnostic };
  const { transport } = options;
  const attempts = new WeakMap<AbortSignal, Attempt>();
  const summaries = new WeakMap<Error, string>();
  const retries = new WeakMap<Error, number>();
  let currentAttempt: Attempt | undefined;
  const send: Transport["send"] = async (request, signal) => {
    const attempt = signal === undefined ? undefined : attempts.get(signal);
    if (attempt === undefined) {
      return await transport.send(request, signal);
    }
    // The provider may retry this read. Only report data from its last request.
    const diagnostic: RequestDiagnostic = { ...requestAction(request), request };
    attempt.request = diagnostic;
    try {
      const response = await transport.send(request, signal);
      Object.assign(diagnostic, { status: response.status, retryAt: retryAfterAt(response) });
      return {
        ...response,
        text: async () => {
          try {
            return await response.text();
          } catch (error) {
            diagnostic.failure = transportMessage(error, request);
            throw error;
          }
        },
      };
    } catch (error) {
      diagnostic.failure = transportMessage(error, request);
      throw error;
    }
  };

  const recordFailure = (error: unknown, request: RequestDiagnostic | undefined): void => {
    if (!(error instanceof Error)) {
      return;
    }

    summaries.set(error, restoreSummary(error, request));
    const retry = request?.retryAt ?? (isProviderError(error) ? error.retryAt : undefined);
    if (retry !== undefined) {
      retries.set(error, retry);
    }
  };

  const wrap =
    (restore: NonNullable<AccountAccess["restore"]>): typeof restore =>
    async (instance, signal) => {
      if (signal === undefined) {
        return await restore(instance);
      }
      const attempt: Attempt = {};
      attempts.set(signal, attempt);
      currentAttempt = attempt;
      try {
        return await restore(instance, signal);
      } catch (error) {
        recordFailure(error, attempt.request);
        throw error;
      } finally {
        attempts.delete(signal);
        if (currentAttempt === attempt) {
          currentAttempt = undefined;
        }
      }
    };
  const message = (error: unknown, deadline?: string): string =>
    (deadline === undefined && error instanceof Error ? summaries.get(error) : undefined) ??
    restoreSummary(error, currentAttempt?.request, deadline);
  const retryAt = (error: unknown): number | undefined =>
    error instanceof Error ? (retries.get(error) ?? providerRetryAt(error)) : undefined;
  const provider = createEjudgeProvider({ ...options, transport: { kind: transport.kind, send } });
  const { restore } = provider.account;
  const account =
    restore === undefined ? provider.account : { ...provider.account, restore: wrap(restore) };
  return { message, provider: { ...provider, account }, retryAt };
};
