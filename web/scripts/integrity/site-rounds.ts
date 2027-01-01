import type { SiteCheck } from "./checksums.ts";

import {
  backoff,
  pause,
  siteAttempts,
  TransientError,
  Unavailable,
  verificationDeadline,
} from "./retry.ts";
import { IntegrityMismatch } from "./site-fetch.ts";

type FileChecks = {
  read: (check: SiteCheck, round: number) => Promise<void>;
  warn: (message: string) => void;
  confirm?: () => Promise<void>;
};

function finalFailure(previous: Error | undefined, error: unknown, path: string) {
  // A concurrent deadline must not replace a final status or response error.
  if (previous !== undefined && !(previous instanceof Unavailable)) {
    return previous;
  }
  return error instanceof Error ? error : new Error(`Checking ${path} — unknown failure`);
}

async function readRound(
  pending: SiteCheck[],
  reader: FileChecks,
  { round, mismatches }: { round: number; mismatches: Map<SiteCheck, string> },
) {
  let cursor = 0;
  let delay = 0;
  // Retry-After counts from the response, not from the end of a pass that may take minutes.
  let retryAt = 0;
  const failures: SiteCheck[] = [];
  let fatal: Error | undefined;
  const checkOne = async (check: SiteCheck) => {
    try {
      await reader.read(check, round);
      mismatches.delete(check);
    } catch (error) {
      if (error instanceof IntegrityMismatch) {
        mismatches.set(check, error.message);
      } else if (error instanceof TransientError) {
        delay = Math.max(delay, backoff(round, true));
        retryAt = Math.max(retryAt, Date.now() + error.retryAfterMs);
      } else {
        fatal = finalFailure(fatal, error, check.path);
        return;
      }
      reader.warn(error.message);
      failures.push(check);
    }
  };
  const worker = async () => {
    while (fatal === undefined && Date.now() < verificationDeadline) {
      const check = pending[cursor++];
      if (check === undefined) {
        return;
      }
      await checkOne(check);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (fatal !== undefined) {
    throw fatal;
  }
  if (Date.now() >= verificationDeadline) {
    throw new Unavailable("Site verification deadline reached");
  }
  return { failures, delay, retryAt };
}

async function readPending(
  checks: SiteCheck[],
  reader: FileChecks,
  mismatches: Map<SiteCheck, string>,
) {
  let pending = checks;
  for (let round = 0; round < siteAttempts; round++) {
    const { failures, delay, retryAt } = await readRound(pending, reader, { round, mismatches });
    pending = failures;
    if (pending.length === 0 || round + 1 === siteAttempts) {
      break;
    }
    if (mismatches.size === 0) {
      await pause(Math.max(delay, retryAt - Date.now()));
      continue;
    }
    if (reader.confirm === undefined || round >= 2) {
      break;
    }
    await reader.confirm();
    await pause(Math.max(delay, 5000 * (round + 1), retryAt - Date.now()));
  }
  return pending.length;
}

/** Finish each pass before retrying. Only the original two CDN rereads in CI may clear
a mismatch. Losing a later request or failing to confirm the deployment cannot clear it. */
export async function readInRounds(checks: SiteCheck[], reader: FileChecks): Promise<void> {
  const mismatches = new Map<SiteCheck, string>();
  let checked = 0;
  const read: FileChecks["read"] = async (check, round) => {
    await reader.read(check, round);
    checked++;
  };
  try {
    const missing = await readPending(checks, { ...reader, read }, mismatches);
    if (missing > 0) {
      throw new Unavailable(`Could not verify ${missing}`);
    }
  } catch (error) {
    if (mismatches.size > 0) {
      throw new IntegrityMismatch([...mismatches.values()].join("\n"), { cause: error });
    }
    if (error instanceof Unavailable) {
      const message = `Checked ${checked}/${checks.length} resources. ${error.message}`;
      throw new Unavailable(message, { cause: error });
    }
    throw error;
  }
}
