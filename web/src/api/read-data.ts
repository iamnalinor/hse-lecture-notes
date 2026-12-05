/** Replaced by the filesystem transport in the static build. */
export const readData = async (url: string): Promise<Response> =>
  await fetch(url, { signal: AbortSignal.timeout(30_000) });
