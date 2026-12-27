import type { FetchLike, LlmRoundRequest } from "../types";

import { settled } from "../promises";
import { isNonEmpty } from "../text";
import { LlmConfigError, LlmUpstreamError, type UpstreamDiagnostics } from "./errors";
import { object, type Raw } from "./json";

/*
The rules every API-key provider shares: the key goes only to an HTTPS endpoint from our own
configuration, redirects are not followed, the key and the error text stay out of diagnostics and a possibly
billable request is never retried.
*/

const MAX_ERROR_BODY_CHARS = 16_000;
const IDENTIFIER = /^[\w.[\]-]{1,100}$/u;
// Rate-limit and request-id headers say which limit was hit and let the provider trace the request.
const DIAGNOSTIC_HEADER =
  /^(?:retry-after$|x-ratelimit-|anthropic-ratelimit-|x-request-id$|request-id$)/u;

function parseUrl(name: string, value: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new LlmConfigError(`${name} must be an absolute HTTP(S) URL`);
  }
}

/** A URL that would put a secret somewhere else than the path: credentials, query, fragment. */
const hasExtraParts = (url: URL, raw: string): boolean =>
  /[?#]/.test(raw) || isNonEmpty(url.username) || isNonEmpty(url.password);

/** The base URL from the variable `name` (or the default), without trailing slashes. */
export function apiBaseUrl(name: string, configured: string | undefined, fallback: string): string {
  const trimmed = configured?.trim();
  const baseUrl = isNonEmpty(trimmed) ? trimmed : fallback;
  const parsed = parseUrl(name, baseUrl);
  if (!["https:", "http:"].includes(parsed.protocol) || hasExtraParts(parsed, baseUrl)) {
    throw new LlmConfigError(
      `${name} must be an HTTP(S) URL without credentials, query or fragment`,
    );
  }
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (!isLoopback && parsed.protocol === "http:") {
    throw new LlmConfigError(`${name} must use HTTPS except for loopback hosts`);
  }
  // eslint-disable-next-line sonarjs/super-linear-regex -- the URL comes from our own configuration
  return parsed.href.replace(/\/+$/, "");
}

/** Reads at most `limit` characters of a body and cancels the rest, which may never end. */
async function readPrefix(body: null | ReadableStream<Uint8Array>, limit: number): Promise<string> {
  if (body === null) {
    return "";
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < limit) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // A broken error body still leaves the status and headers to report.
  } finally {
    await settled(reader.cancel());
  }
  return text;
}

const safeHeaders = (response: Response, apiKey: string): Record<string, string> =>
  Object.fromEntries(
    [...response.headers]
      .filter(([name]) => DIAGNOSTIC_HEADER.test(name))
      .map(([name, value]) => [name, value.replaceAll(apiKey, "***")]),
  );

/** The fields a provider is classified by: the identifiers of its `error` object and its own message. */
export type UpstreamErrorFields = { code: string; message: string; type: string };

/** The `error` object of an API error body; null when the body is not one. */
function errorObject(body: string): null | Raw {
  try {
    return object(object(JSON.parse(body))?.error);
  } catch {
    return null;
  }
}

const textField = (error: null | Raw, name: "code" | "message" | "type"): string => {
  const value = error?.[name];
  return typeof value === "string" ? value : "";
};

/** Identifiers of an error body such as `{"error":{"type":"…","code":"…","message":"…"}}`, never its prose. */
function errorFields(error: null | Raw, apiKey: string): Record<string, string> {
  if (error === null) {
    return {};
  }
  return Object.fromEntries(
    ["type", "code", "param"].flatMap((name): [string, string][] => {
      const value = error[name];
      return typeof value === "string" && IDENTIFIER.test(value) && !value.includes(apiKey)
        ? [[name, value]]
        : [];
    }),
  );
}

export type ApiCall = {
  /** For error messages, such as `OpenAI`. */
  label: string;
  url: string;
  apiKey: string;
  headers: Record<string, string>;
  body: unknown;
  /** The error code of a refused request, read from the fields of the provider's error and never from other prose. */
  failureCode: (status: number, fields: UpstreamErrorFields) => string;
  emptyBodyCode: string;
  /** The caller's cancellation. */
  signal: LlmRoundRequest["signal"];
};

async function refused(call: ApiCall, response: Response): Promise<LlmUpstreamError> {
  const body = await readPrefix(response.body, MAX_ERROR_BODY_CHARS);
  const parsed = errorObject(body);
  const code = call.failureCode(response.status, {
    code: textField(parsed, "code"),
    message: textField(parsed, "message"),
    type: textField(parsed, "type"),
  });
  const error = errorFields(parsed, call.apiKey);
  const diagnostics: UpstreamDiagnostics = {
    headers: safeHeaders(response, call.apiKey),
    ...(Object.keys(error).length > 0 && { error }),
  };
  const message = `${call.label} API HTTP ${response.status}`;
  return new LlmUpstreamError(response.status, code, { message, diagnostics });
}

/**
POSTs one streaming model request and hands the response stream to `parse`. The stream is
aborted by the caller's signal or by `abort`, which the parser calls on an oversized response.
*/
export async function streamModelRequest<T>(
  fetchImpl: FetchLike,
  call: ApiCall,
  parse: (body: ReadableStream<Uint8Array>, abort: () => void) => Promise<T>,
): Promise<T> {
  const { signal } = call;
  signal.throwIfAborted();
  const localAbort = new AbortController();
  const onAbort = () => {
    localAbort.abort(signal.reason);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await fetchImpl(call.url, {
      method: "POST",
      redirect: "manual",
      headers: { ...call.headers, "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(call.body),
      signal: localAbort.signal,
    });
    if (!response.ok) {
      throw await refused(call, response);
    }
    if (response.body === null) {
      const message = `${call.label} API returned empty stream`;
      throw new LlmUpstreamError(502, call.emptyBodyCode, { message });
    }
    // Never replay a possibly billable request automatically after an HTTP/stream failure.
    return await parse(response.body as ReadableStream<Uint8Array>, () => {
      localAbort.abort("max_response_chars");
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export const defaultFetch: FetchLike = async (input, init) => await globalThis.fetch(input, init);
