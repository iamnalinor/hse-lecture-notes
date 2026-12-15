// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- only an interface merges into Vite's ImportMetaEnv
interface ImportMetaEnv {
  readonly VITE_CHAT_API_URL?: string;
  readonly VITE_TELEGRAM_CLIENT_ID?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_CONTESTS_EJUDGE_ORIGIN?: string;
  readonly SOURCE_DATE: string;
}
