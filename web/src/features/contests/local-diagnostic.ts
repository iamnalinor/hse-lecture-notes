import type { HttpRequest } from "@iamnalinor/better-judge/contract";

const REDACTED = "[скрыто]";
const CREDENTIAL_FIELDS = new Set([
  "password",
  "passwd",
  "oldpasswd",
  "newpasswd",
  "newpasswd1",
  "newpasswd2",
  "пароль",
  "sid",
  "ejsid",
  "token",
  "accesstoken",
  "refreshtoken",
  "browsertoken",
  "session",
  "sessiontoken",
  "allowancetoken",
  "turnstiletoken",
  "idtoken",
  "apitoken",
  "csrftoken",
  "токен",
  "hsechatbrowsertoken",
  "hsechatsessiontoken",
  "hsechatallowancetoken",
  "hseallowance",
]);
export const isCredentialField = (name: string): boolean =>
  CREDENTIAL_FIELDS.has(name.toLowerCase().replaceAll(/[_-]/gu, ""));
const CREDENTIAL_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie)$/iu;
const FIELD_LABEL = /(?<![\p{L}\d_-])["']?([\p{L}\d_-]+)["']?[ \t]*[:=][ \t]*/gu;
const URL_PASSWORD = /(https?:\/\/[^:/\s]+:)[^@/\s]+(@)/giu;
const QUOTED_VALUE = /^(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')/u;
const VALUE_END = /[\s&,;\])}]/u;
const HEADER_END = / \u{B7} |[\r\n]/u;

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
  const url = URL.parse(request.url);
  const fields = [...(url?.searchParams ?? []), ...(request.body ?? [])];
  const values = fields.flatMap(([name, value]) =>
    typeof value === "string" && isCredentialField(name) ? value : [],
  );
  const headers = Object.entries(request.headers ?? {}).flatMap((entry) => headerSecrets(entry));
  const unique = new Set([url?.password ?? "", ...values, ...headers]);
  unique.delete("");
  return [...unique].toSorted((left, right) => right.length - left.length);
};

const valueLength = (rest: string, isHeader: boolean): number => {
  if (rest.startsWith(REDACTED)) {
    return REDACTED.length;
  }
  const quoted = QUOTED_VALUE.exec(rest)?.[0];
  if (quoted !== undefined) {
    return quoted.length;
  }
  const isStartsQuote = rest.startsWith('"') || rest.startsWith("'");
  const end = rest.search(isHeader || isStartsQuote ? HEADER_END : VALUE_END);
  return end === -1 ? rest.length : end;
};

const redactFields = (message: string): string => {
  let safe = "";
  let cursor = 0;
  for (const match of message.matchAll(FIELD_LABEL)) {
    const name = match[1] ?? "";
    const isHeader = CREDENTIAL_HEADER.test(name);
    if (match.index < cursor || (!isHeader && !isCredentialField(name))) {
      continue;
    }
    const valueStart = match.index + match[0].length;
    safe += message.slice(cursor, valueStart) + REDACTED;
    cursor = valueStart + valueLength(message.slice(valueStart), isHeader);
  }
  return safe + message.slice(cursor);
};

/** Use only exception text in local diagnostics. Do not copy a request or response into it. */
export const redactDiagnostic = (message: string, request?: HttpRequest): string => {
  let safe = redactFields(message.replaceAll(URL_PASSWORD, "$1[скрыто]$2"));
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
