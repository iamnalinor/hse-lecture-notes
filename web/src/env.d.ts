// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- only an interface merges into Vite's ImportMetaEnv
interface ImportMetaEnv {
  readonly VITE_CHAT_API_URL?: string;
  readonly VITE_TELEGRAM_CLIENT_ID?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_CONTESTS_EJUDGE_ORIGIN?: string;
  /** ISO timestamp of the build (dev: server start): the build id, shown in the footer and in `version.json`. Set in vite.config.ts. */
  readonly BUILD_TIME: string;
}
