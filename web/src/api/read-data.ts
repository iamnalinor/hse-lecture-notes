import { fetchWithTimeouts } from "./fetch-with-timeouts.ts";

/** Replaced by the filesystem transport in the static build. */
export const readData = async (url: string): Promise<Response> =>
  await fetchWithTimeouts(url, {}, 30_000);
