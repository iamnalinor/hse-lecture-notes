/* eslint-disable security/detect-non-literal-fs-filename -- opens log files under .cache/ for spawned processes */
import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { env } from "node:process";
import { fileURLToPath } from "node:url";

/** `web/` — the directory every heavy command (build, vite, the stand) runs in. The config exports it:
workers cannot rely on `import.meta.url` of the transpiled test modules. */
export const webDir =
  env["CONTESTS_E2E_WEB_DIR"] ?? fileURLToPath(new URL("../../../", import.meta.url));
/** `backend/` — the relay Worker's checkout used for `wrangler dev`. */
export const backendDir = path.resolve(webDir, "../backend");
export const processLogsDir = path.join(webDir, ".cache", "contests-e2e");

export type RunOutcome = { readonly isOk: boolean; readonly out: string };

export type RunSpec = {
  readonly args: readonly string[];
  readonly command: string;
  readonly cwd: string;
  readonly vars?: Record<string, string>;
};

export const runSync = (spec: RunSpec): RunOutcome => {
  const run = spawnSync(spec.command, spec.args, {
    cwd: spec.cwd,
    encoding: "utf8",
    env: { ...process.env, ...spec.vars },
  });
  const out = `${run.stdout}${run.stderr}`.trim();
  if (run.status === 0) {
    return { isOk: true, out };
  }
  const cause = run.error === undefined ? `exit ${String(run.status)}` : String(run.error);
  return { isOk: false, out: `${out}\n(${spec.command} ${cause})`.trim() };
};

export type SpawnSpec = {
  readonly args: readonly string[];
  readonly command: string;
  readonly cwd: string;
  readonly log: string;
  readonly vars?: Record<string, string>;
};

/** A detached child in its own process group, so `kill(-pid)` reaches the whole tree. */
export const spawnDetached = (spec: SpawnSpec): number => {
  mkdirSync(processLogsDir, { recursive: true });
  const log = openSync(path.join(processLogsDir, `${spec.log}.log`), "w");
  try {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      detached: true,
      env: { ...process.env, ...spec.vars },
      stdio: ["ignore", log, log],
    });
    child.unref();
    if (child.pid === undefined) {
      throw new Error(`${spec.command} did not start`);
    }
    return child.pid;
  } finally {
    closeSync(log);
  }
};

export const isProcessAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

export const stopTree = (pid: number): void => {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    // already gone
  }
};

export const waitUntil = async (
  what: string,
  isUp: () => boolean | Promise<boolean>,
  seconds: number,
): Promise<void> => {
  for (let tried = 0; tried < seconds; tried += 1) {
    try {
      if (await isUp()) {
        return;
      }
    } catch {
      // not up yet
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1000);
    });
  }
  throw new Error(`${what} did not come up in ${String(seconds)} s`);
};

export const isHttpOk = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
};

/* eslint-enable security/detect-non-literal-fs-filename -- paired with the disable above */
