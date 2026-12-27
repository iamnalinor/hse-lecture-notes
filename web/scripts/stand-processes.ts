import { readFileSync } from "node:fs";

/** Processes of the contests stand: whose they are and how to stop them. */

export type Started = { readonly pid: number; readonly startTicks?: string | undefined };

/** Field 22 of `/proc/<pid>/stat`: a pid taken again by another process, after a reboot say, starts at another time. */
export const startTicks = (pid: number): string | undefined => {
  try {
    // The command name before it is in parentheses and may hold spaces.
    return readFileSync(`/proc/${String(pid)}/stat`, "utf8")
      .split(") ")
      .at(-1)
      ?.split(" ", 20)[19];
  } catch {
    return undefined; // The process ended before its file was read.
  }
};

export const requireProc = (current: typeof startTicks): void => {
  if (current(process.pid) === undefined) {
    throw new Error(
      "The contests stand needs Linux with readable /proc to verify process identities",
    );
  }
};

const isIdentified = ({ pid, startTicks: recorded }: Started): boolean =>
  recorded !== undefined &&
  recorded !== "" &&
  pid > 1 &&
  pid <= 2_147_483_647 &&
  Number.isSafeInteger(pid);

/** Whether any process is left in the group, its leader or not. */
export const isGroupAlive = (pid: number): boolean => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
};

const REASONS = {
  ended: "has already ended",
  orphaned: "left alone, the leader of the group has ended, but other processes are running",
  unknown: "left alone, process identity could not be verified",
} as const;

const stateOf = (
  started: Started,
  {
    current,
    hasGroup,
  }: { readonly current: typeof startTicks; readonly hasGroup: typeof isGroupAlive },
): "running" | keyof typeof REASONS => {
  if (!isIdentified(started)) {
    return "unknown";
  }
  const ticks = current(started.pid);
  // The children may hold the ports. Whose group it is cannot be checked without the leader.
  if (ticks === undefined && hasGroup(started.pid)) {
    return "orphaned";
  }
  // With other ticks nothing of ours is left: a pid is not taken again while its group has processes.
  return ticks === started.startTicks ? "running" : "ended";
};

export const stopStarted = (
  entries: readonly (number | Started)[],
  {
    current,
    hasGroup,
    kill,
    warn,
  }: {
    readonly current: typeof startTicks;
    readonly hasGroup: typeof isGroupAlive;
    readonly kill: (pid: number, signal: "SIGTERM") => void;
    readonly warn: (message: string) => void;
  },
): (number | Started)[] => {
  /** Whether the entry must stay for another attempt. */
  const isLeft = (entry: number | Started): boolean => {
    // kill(-1) addresses every process the caller can signal.
    const processInfo = typeof entry === "number" ? { pid: entry } : entry;
    const { pid } = processInfo;
    const state = stateOf(processInfo, { current, hasGroup });
    if (state !== "running") {
      warn(`PID ${String(pid)}: ${REASONS[state]}`);
      return state !== "ended";
    }
    try {
      kill(-pid, "SIGTERM");
      return false;
    } catch {
      warn(`Could not stop PID ${String(pid)}`);
      return true;
    }
  };
  return entries.filter((entry) => isLeft(entry));
};
