import type { HttpRequest } from "@iamnalinor/better-judge/contract";

import {
  CREDENTIAL_HEADER,
  isCredentialField,
  redactCredentialFields,
} from "#web/domain/credential-redaction.ts";
import { parseUrl } from "#web/domain/url.ts";

const headerSecrets = ([name, value]: readonly [string, string]): readonly string[] => {
  if (!CREDENTIAL_HEADER.test(name)) {
    return [];
  }
  if (name.toLowerCase() === "cookie") {
    return [value, ...value.split(";").map((part) => part.trim().split("=").slice(1).join("="))];
  }
  return [value, value.replace(/^\S+\s+/u, "")];
};

const requestSecrets = (request: HttpRequest): readonly string[] => {
  const url = parseUrl(request.url);
  const fields = [...(url?.searchParams ?? []), ...(request.body ?? [])];
  const values = fields.flatMap(([name, value]) =>
    typeof value === "string" && isCredentialField(name) ? value : [],
  );
  const headers = Object.entries(request.headers ?? {}).flatMap((entry) => headerSecrets(entry));
  const unique = new Set([url?.password ?? "", ...values, ...headers]);
  unique.delete("");
  return [...unique].toSorted((left, right) => right.length - left.length);
};

/** Use only exception text in local diagnostics. Do not copy a request or response into it. */
export const redactDiagnostic = (message: string, request?: HttpRequest): string => {
  let safe = redactCredentialFields(message);
  const secrets = request === undefined ? [] : requestSecrets(request);
  for (const value of secrets) {
    const encoded = new URLSearchParams({ v: value }).toString().slice(2);
    safe = safe
      .replaceAll(value, "[скрыто]")
      .replaceAll(encoded, "[скрыто]")
      .replaceAll(encoded.replaceAll("+", "%20"), "[скрыто]");
  }
  return safe;
};

export const exceptionText = (error: unknown, request?: HttpRequest): string | undefined => {
  const thrownText = typeof error === "string" ? error : "";
  const text = error instanceof Error ? error.message : thrownText;
  return text.trim() === "" ? undefined : redactDiagnostic(text, request);
};

// Provider errors also reach the package's logger. Keep local-only detail out of their fields.
const localDetails = new WeakMap<Error, string>();
export const localDetailOf = (error: Error): string | undefined => localDetails.get(error);
export const withLocalDetail = <T extends Error>(error: T, detail?: string): T => {
  if (detail !== undefined) {
    localDetails.set(error, detail);
  }
  return error;
};
