import { env } from "node:process";

/** The stand reads the same variables (`web/scripts/dev-contests.ts`), so overrides stay consistent on both sides. */
export const sitePort = Number(env["STAND_SITE_PORT"] ?? 5173);
export const ejudgePort = Number(env["STAND_EJUDGE_PORT"] ?? 18_081);
/** Static server for the production build (`bun run build`, served by `vite preview`). */
export const previewPort = Number(env["STAND_PREVIEW_PORT"] ?? 4175);
/** Relay and site for the rate-limit scenario, raised by the spec itself with the production limits in force. */
export const limitsRelayPort = Number(env["STAND_LIMITS_API_PORT"] ?? 8788);
export const limitsSitePort = Number(env["STAND_LIMITS_SITE_PORT"] ?? 5174);

export const siteUrl = `http://localhost:${String(sitePort)}`;
export const previewUrl = `http://localhost:${String(previewPort)}`;
export const limitsSiteUrl = `http://localhost:${String(limitsSitePort)}`;
