export const GROUPS = Array.from({ length: 10 }, (_, i) => `26${i + 1}`);

export type Status = "AC" | "DQ" | "OK" | "RJ" | null;
export type Problems = Record<string, Status>;
export type Students = Record<string, Problems>;
export type Group = {
  etag: null | string;
  retrieved_at: number;
  contests: Record<string, Students>;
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
