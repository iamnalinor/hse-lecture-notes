// Better Judge recognizes this exact placeholder when it redacts a diagnostic a second time.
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
export const CREDENTIAL_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie)$/iu;
const FIELD_LABEL = /(?<![\p{L}\d_-])["']?([\p{L}\d_-]+)["']?[ \t]*[:=][ \t]*/gu;
const URL_PASSWORD = /(https?:\/\/[^:/\s]+:)[^@/\s]+(@)/giu;
const QUOTED_VALUE = /^(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')/u;
const VALUE_END = /[\s&,;\])}]/u;
const HEADER_END = / \u{B7} |[\r\n]/u;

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

export const redactCredentialFields = (message: string): string => {
  const diagnostic = message.replaceAll(URL_PASSWORD, "$1[скрыто]$2");
  // eslint-disable-next-line functional/no-let -- Accumulate redacted segments without scanning the message again.
  let safe = "";
  // eslint-disable-next-line functional/no-let -- Skip field matches inside credential values already replaced.
  let cursor = 0;
  for (const match of diagnostic.matchAll(FIELD_LABEL)) {
    const name = match[1] ?? "";
    const isHeader = CREDENTIAL_HEADER.test(name);
    if (match.index < cursor || (!isHeader && !isCredentialField(name))) {
      continue;
    }
    const valueStart = match.index + match[0].length;
    safe += diagnostic.slice(cursor, valueStart) + REDACTED;
    cursor = valueStart + valueLength(diagnostic.slice(valueStart), isHeader);
  }
  return safe + diagnostic.slice(cursor);
};
