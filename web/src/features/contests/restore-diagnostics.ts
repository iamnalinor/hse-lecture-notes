import {
  type AccountAccess,
  isProviderError,
  type Transport,
} from "@iamnalinor/better-judge/contract";
import { createEjudgeProvider } from "@iamnalinor/better-judge/provider-ejudge";

const TRANSPORT_CODES = new Set([
  "allowance_rate_limited",
  "allowance_refused",
  "allowance_timeout",
  "invalid_assets_url",
  "invalid_relay_url",
  "invalid_request_url",
  "relay_not_configured",
  "relay_url_failed",
  "transport_disposed",
  "transport_error",
  "wasm_load_failed",
  "worker_crashed",
  "worker_message_error",
  "worker_not_ready",
]);
const NUMERIC_TRANSPORT_DETAIL = /^(?:curl_[1-9]\d{0,2}|\d{1,6} ms)$/u;
const TRUSTED_JUDGE_CAUSES = new Set<unknown>([
  "judge rejected request",
  "invalid registration reply",
  "password change required",
]);
const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);

const browserMessage = (error: unknown): string => {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "AbortError: запрос отменен";
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "TimeoutError: истекло время ожидания запроса";
  }
  if (error instanceof TypeError && BROWSER_MESSAGE.has(error.message)) {
    return error.message;
  }
  return "Безопасная диагностика ошибки недоступна";
};

const transportMessage = (error: unknown): string => {
  if (!isProviderError(error)) {
    return browserMessage(error);
  }
  const detail = error.message.slice(error.kind.length + 2, -1);
  return error.message === `${error.kind} (${detail})` &&
    (TRANSPORT_CODES.has(detail) || NUMERIC_TRANSPORT_DETAIL.test(detail))
    ? error.message
    : error.kind;
};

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

/** Preserve transport diagnostics across the provider's error normalization, scoped to account restore. */
export const createProviderWithRestoreDiagnostics = (
  options: Parameters<typeof createEjudgeProvider>[0],
) => {
  type RequestDiagnostic = { readonly label: string; failure?: string; status?: number };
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
        const isTransportFailure = isProviderError(error) && error.cause === "transport failure";
        const message =
          (isTransportFailure ? attempt.request?.failure : undefined) ?? judgeMessage(error);
        const status = attempt.request?.status;
        const http = status === undefined ? "" : ` · HTTP ${String(status)}`;
        if (error instanceof Error) {
          summaries.set(error, `${attempt.request?.label ?? "eJudge"}${http} · ${message}`);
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
