export const GROUPS = Array.from({ length: 10 }, (_, i) => `26${i + 1}`);

export function isHomeworkId(value: string): boolean {
  return /^[1-9]\d{0,8}$/u.test(value);
}

// A validator is only a cache hint. Discard invalid values (including "*")
// so a full GET can refresh the group without losing its previous statuses.
export function safeEtag(value: unknown): null | string {
  if (typeof value !== "string") {
    return null;
  }
  const tag = value.startsWith("W/") ? value.slice(2) : value;
  if (tag.length < 2 || !tag.startsWith('"') || !tag.endsWith('"')) {
    return null;
  }
  const opaque = tag.slice(1, -1);
  for (const char of opaque) {
    if (!isEtagChar(char)) {
      return null;
    }
  }
  return value;
}

// HTTP etagc permits visible bytes except double quotes, plus obs-text.
function isEtagChar(char: string): boolean {
  const byte = char.codePointAt(0) ?? 0;
  return byte !== 34 && byte !== 127 && byte >= 33 && byte <= 255;
}

export type Status = "AC" | "DQ" | "OK" | "RJ" | null;
export type Problems = Record<string, Status>;
export type Students = Record<string, Problems>;
export type Group = {
  etag: null | string;
  retrieved_at: number;
  contests: Record<string, Students>;
  /** By contest, Unix time in milliseconds. Absent in snapshots made before deadlines were read; a contest may have none. */
  deadlines?: Record<string, number>;
};

export type GroupRequest = {
  group: string;
  etag: null | string;
  /** Absolute Unix time in milliseconds, including time for retries. */
  deadline: number;
};

export type SourceFailure = {
  reason:
    | "body_limit"
    | "deadline"
    | "invalid_page"
    | "transport"
    | "unknown_status"
    | `http_${number}`;
};

/**
Return a complete group with the publication time, or null if unchanged.
A failure preserves the previous snapshot and validator. Never return partial
tables or put student data in failure reasons.
*/
export type HomeworkSource = (request: GroupRequest) => Promise<Group | null | SourceFailure>;
