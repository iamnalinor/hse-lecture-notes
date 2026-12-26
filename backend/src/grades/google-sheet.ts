import type { FetchLike } from "../types";

import { readBoundedText } from "../http/request-json";

const TIMEOUT_MS = 20_000;
/** The largest sheet takes 130 KB. */
const MAX_BYTES = 2_000_000;

export type SheetAddress = { readonly spreadsheetId: string; readonly gid: number };

/** Why a source gave nothing. The code is stored and logged, so it never quotes a link or a cell. */
export class SourceError extends Error {}

/** One sheet as CSV. The link must be open to anyone who has it; that also works for uploaded Office files. */
export async function fetchSheet(fetcher: FetchLike, address: SheetAddress): Promise<string> {
  const { gid, spreadsheetId } = address;
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
  let response;
  let body;
  try {
    response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = await readBoundedText(response, MAX_BYTES);
  } catch {
    throw new SourceError("transport");
  }
  if (!response.ok) {
    throw new SourceError(`http_${response.status}`);
  }
  // A closed document answers 200 with a sign-in page.
  if (response.headers.get("Content-Type")?.startsWith("text/csv") !== true) {
    throw new SourceError("not_csv");
  }
  if (body === null) {
    throw new SourceError("too_large");
  }
  return body.text;
}
