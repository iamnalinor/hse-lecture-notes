import type { Transport } from "@iamnalinor/better-judge/contract";

export {
  type HttpRequest,
  type HttpResponse,
  isProviderError,
  type Logger,
  noopLogger,
  type ProviderError,
  providerError,
  type Transport,
} from "@iamnalinor/better-judge/contract";

export type RecycleOptions = {
  /** Recycle only sessions bound to this origin, or all origins when omitted. */
  readonly origin?: string;
  /** Drop persisted cookies for the recycled session(s) instead of carrying them forward. */
  readonly clearCookies?: boolean;
};

export type WsproxyTransport = Transport & {
  readonly kind: "wsproxy";
  readonly warmup?: () => void;
  readonly recycle: (options?: RecycleOptions) => Promise<void>;
  readonly dispose: () => void;
};

export const createAbortError = (): DOMException =>
  new DOMException("The operation was aborted.", "AbortError");

export const isAbortError = (error: unknown): boolean =>
  (error instanceof Error || error instanceof DOMException) && error.name === "AbortError";
