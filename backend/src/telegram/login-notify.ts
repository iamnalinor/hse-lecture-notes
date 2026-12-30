import type { Env, FetchLike } from "../types";

import { isNonEmpty } from "../text";
import { escapeTelegramHtml, sendTelegramMessage } from "./bot-api";

const MOSCOW_OFFSET_MS = 3 * 3_600_000;

const MONTHS_RU = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const BROWSER_PATTERNS: readonly [RegExp, string][] = [
  [/YaBrowser\//u, "Yandex Browser"],
  [/Edg(?:A|iOS)?\//u, "Edge"],
  [/(?:OPR|Opera)\//u, "Opera"],
  [/SamsungBrowser\//u, "Samsung Internet"],
  [/(?:Firefox|FxiOS)\//u, "Firefox"],
  [/(?:Chrome|CriOS)\//u, "Chrome"],
  [/Safari\//u, "Safari"],
];

const OS_PATTERNS: readonly [RegExp, string][] = [
  [/iPhone|iPad|iPod/u, "iOS"],
  [/Android/u, "Android"],
  [/Windows/u, "Windows"],
  [/Macintosh|Mac OS X/u, "macOS"],
  [/CrOS/u, "ChromeOS"],
  [/Linux/u, "Linux"],
];

function matchLabel(userAgent: string, patterns: readonly [RegExp, string][]): null | string {
  for (const [pattern, label] of patterns) {
    if (pattern.test(userAgent)) {
      return label;
    }
  }
  return null;
}

/** Extracts coarse browser and OS names from User-Agent, omitting any unknown part. */
export function describeClientDevice(userAgent: null | string | undefined): string {
  if (!isNonEmpty(userAgent?.trim())) {
    return "";
  }
  const parts = [
    matchLabel(userAgent, BROWSER_PATTERNS),
    matchLabel(userAgent, OS_PATTERNS),
  ].filter((part): part is string => part !== null);
  return parts.join(", ");
}

/** Formats Unix ms in Moscow time (UTC+3), e.g. `29 декабря, 18:12 МСК`. */
export function formatMoscowLoginTime(nowMs: number): string {
  const msk = new Date(nowMs + MOSCOW_OFFSET_MS);
  const day = msk.getUTCDate();
  const month = MONTHS_RU[msk.getUTCMonth()] ?? "";
  const hours = String(msk.getUTCHours()).padStart(2, "0");
  const minutes = String(msk.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month}, ${hours}:${minutes} МСК`;
}

export function formatLoginNotificationHtml(
  nowMs: number,
  { ip, userAgent }: { ip: null | string; userAgent: null | string },
): string {
  const time = formatMoscowLoginTime(nowMs);
  const device = describeClientDevice(userAgent);
  const lines = [
    "Выполнен вход на hse.nalinor.dev",
    escapeTelegramHtml(isNonEmpty(device) ? `${time}. ${device}` : time),
    // In `code` Telegram makes no link of the address and copies it on a tap.
    ...(ip === null ? [] : [`IP: <code>${escapeTelegramHtml(ip)}</code>`]),
  ];
  return lines.join("\n");
}

/** Sends a best-effort login notification to the signed-in Telegram account; never throws. */
export async function notifyTelegramLogin(
  env: Pick<Env, "TELEGRAM_BOT_TOKEN">,
  details: { telegramId: number; nowMs: number; ip: null | string; userAgent: null | string },
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!isNonEmpty(botToken)) {
    return;
  }
  await sendTelegramMessage(
    botToken,
    {
      chat_id: details.telegramId,
      text: formatLoginNotificationHtml(details.nowMs, details),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    },
    fetchImpl,
  );
}
