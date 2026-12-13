import {
  type AccountAccess,
  isProviderError,
  type Transport,
} from "@iamnalinor/better-judge/contract";
import { createEjudgeProvider } from "@iamnalinor/better-judge/provider-ejudge";

import { browserMessage, transportMessage } from "./diagnostic-details.ts";

const TRUSTED_JUDGE_CAUSES = new Set<unknown>([
  "judge rejected request",
  "invalid registration reply",
  "password change required",
]);
const judgeMessage = (error: unknown): string => {
  if (!isProviderError(error)) {
    return browserMessage(error);
  }
  // These messages are fixed by the provider after decoding eJudge's response.
  if (TRUSTED_JUDGE_CAUSES.has(error.cause)) {
    return error.userMessage ?? error.kind;
  }
  return error.kind;
};

const RESTORE_ENDPOINTS = new Set(["/cgi-bin/new-client", "/cgi-bin/new-register"]);
const RESTORE_ACTIONS = new Set([
  "user-contests-json",
  "enter-contest-json",
  "contest-status-json",
]);

const requestLabel = ({ body, url }: Parameters<Transport["send"]>[0]): string => {
  const path = URL.canParse(url) ? new URL(url).pathname : "";
  const endpoint = RESTORE_ENDPOINTS.has(path) ? `eJudge ${path}` : "eJudge";
  const action = body instanceof URLSearchParams ? body.get("action") : null;
  return action !== null && RESTORE_ACTIONS.has(action) ? `${endpoint} · ${action}` : endpoint;
};

type RequestDiagnostic = { readonly label: string; failure?: string; status?: number };

const restoreSummary = (error: unknown, request: RequestDiagnostic | undefined): string => {
  const isTransportFailure = isProviderError(error) && error.cause === "transport failure";
  const message = (isTransportFailure ? request?.failure : undefined) ?? judgeMessage(error);
  const status = request?.status;
  const http = status === undefined ? "" : ` · HTTP ${String(status)}`;
  return `${request?.label ?? "eJudge"}${http} · ${message}`;
};

/** Preserve transport diagnostics across the provider's error normalization, scoped to account restore. */
export const createProviderWithRestoreDiagnostics = (
  options: Parameters<typeof createEjudgeProvider>[0],
) => {
  type Attempt = { request?: RequestDiagnostic };
  const { transport } = options;
  const attempts = new WeakMap<AbortSignal, Attempt>();
  const summaries = new WeakMap<Error, string>();
  const send: Transport["send"] = async (request, signal) => {
    const attempt = signal === undefined ? undefined : attempts.get(signal);
    if (attempt === undefined) {
      return await transport.send(request, signal);
    }
    // The provider may retry this read. Only report data from its last request.
    const diagnostic: RequestDiagnostic = { label: requestLabel(request) };
    attempt.request = diagnostic;
    try {
      const response = await transport.send(request, signal);
      diagnostic.status = response.status;
      return {
        ...response,
        text: async () => {
          try {
            return await response.text();
          } catch (error) {
            diagnostic.failure = transportMessage(error);
            throw error;
          }
        },
      };
    } catch (error) {
      diagnostic.failure = transportMessage(error);
      throw error;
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
      try {
        return await restore(instance, signal);
      } catch (error) {
        if (error instanceof Error) {
          summaries.set(error, restoreSummary(error, attempt.request));
        }
        throw error;
      } finally {
        attempts.delete(signal);
      }
    };
  const message = (error: unknown): string =>
    (error instanceof Error ? summaries.get(error) : undefined) ?? judgeMessage(error);
  const provider = createEjudgeProvider({ ...options, transport: { kind: transport.kind, send } });
  const { restore } = provider.account;
  const account =
    restore === undefined ? provider.account : { ...provider.account, restore: wrap(restore) };
  return { message, provider: { ...provider, account } };
};
