/**
The local contests stand, one command: `bun run dev:contests` (`bun run dev:contests down` stops it).

  Docker eJudge 3.14.0 (seeded, from Better Judge's repo) → the relay (backend `wrangler dev`, the real Worker
  with `EJUDGE_RELAY_TARGETS=lvh.me:<port>`) → this site's dev server, which talks to it through `libcurl.js` as in
  production. Turnstile is Cloudflare's official test pair: the widget and `/v1/allowance` are the real flow.
  Nothing here reaches contest.solutions: the dev-only `VITE_CONTESTS_EJUDGE_ORIGIN` points at the container.

`lvh.me` resolves to 127.0.0.1 and is not an IPv4 literal, which the relay's allowlist would refuse
(`src/features/contests/wsproxy/README.md`).
*/
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env, exit } from "node:process";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../", import.meta.url));
const BACKEND = path.resolve(WEB, "../backend");
const STATE = path.join(WEB, ".cache", "contests-stand");
const PIDS = path.join(STATE, "pids.json");

const EJUDGE_PORT = Number(env["STAND_EJUDGE_PORT"] ?? 18_081);
const API_PORT = Number(env["STAND_API_PORT"] ?? 8787);
const SITE_PORT = Number(env["STAND_SITE_PORT"] ?? 5173);
const IMAGE = env["STAND_EJUDGE_IMAGE"] ?? "better-judge-ejudge:3.14.0";
const CONTAINER = "hse-contests-ejudge";
// Cloudflare's documented Turnstile test keys: the widget passes by itself, siteverify answers for real.
const TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
const TURNSTILE_SECRET = "1x0000000000000000000000000000000AA";
const SITE = `http://localhost:${String(SITE_PORT)}`;
const API = `http://localhost:${String(API_PORT)}`;
const EJUDGE_TARGET = `lvh.me:${String(EJUDGE_PORT)}`;
const WAIT_SECONDS = 120;

type Spawn = {
  readonly args: string[];
  readonly command: string;
  readonly cwd: string;
  readonly log: string;
  readonly vars: Record<string, string>;
};

const sh = (command: string, args: string[], cwd?: string): { isOk: boolean; out: string } => {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { isOk: run.status === 0, out: `${run.stdout}${run.stderr}`.trim() };
};

const waitFor = async (what: string, isUp: () => boolean | Promise<boolean>): Promise<void> => {
  for (let tried = 0; tried < WAIT_SECONDS; tried += 1) {
    try {
      if (await isUp()) {
        return;
      }
    } catch {
      // not up yet
    }
    await Bun.sleep(1000);
  }
  throw new Error(`${what} did not come up in ${String(WAIT_SECONDS)} s`);
};

type Started = { readonly pid: number; readonly startTicks?: string | undefined };

/** Field 22 of `/proc/<pid>/stat`: a pid taken again by another process, after a reboot say, starts at another time. */
const startTicks = (pid: number): string | undefined => {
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

/** What `pids.json` holds; a bare pid is what the previous version wrote. */
const readStarted = (): (number | Started)[] =>
  existsSync(PIDS) ? (JSON.parse(readFileSync(PIDS, "utf8")) as (number | Started)[]) : [];

const remember = (pid: number): void => {
  writeFileSync(PIDS, JSON.stringify([...readStarted(), { pid, startTicks: startTicks(pid) }]));
};

const isIdentified = ({ pid, startTicks: recorded }: Started): boolean =>
  recorded !== undefined &&
  recorded !== "" &&
  pid > 1 &&
  pid <= 2_147_483_647 &&
  Number.isSafeInteger(pid);

export const stopStarted = (
  entries: readonly (number | Started)[],
  {
    current,
    kill,
    warn,
  }: {
    readonly current: typeof startTicks;
    readonly kill: (pid: number, signal: "SIGTERM") => void;
    readonly warn: (message: string) => void;
  },
): (number | Started)[] => {
  /** Whether the entry must stay for another attempt. */
  const isLeft = (entry: number | Started): boolean => {
    // kill(-1) addresses every process the caller can signal.
    const processInfo = typeof entry === "number" ? { pid: entry } : entry;
    const { pid } = processInfo;
    if (!isIdentified(processInfo)) {
      warn(`Left PID ${String(pid)} alone: process identity could not be verified`);
      return true;
    }
    if (current(pid) !== processInfo.startTicks) {
      // After a reboot or a crash no process of ours is left, so nothing must block the next start.
      warn(`PID ${String(pid)} of the stand has already ended`);
      return false;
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

const stopProcesses = (): void => {
  const remaining = stopStarted(readStarted(), {
    current: startTicks,
    kill: (pid, signal) => {
      process.kill(pid, signal);
    },
    warn: console.warn,
  });
  writeFileSync(PIDS, JSON.stringify(remaining));
  if (remaining.length > 0) {
    throw new Error(`Incomplete stop. Check the remaining processes in ${PIDS}`);
  }
};

const down = (): void => {
  mkdirSync(STATE, { recursive: true });
  stopProcesses();
  const removal = sh("docker", ["rm", "-f", CONTAINER]);
  if (!removal.isOk && !removal.out.includes("No such container")) {
    throw new Error(`Could not remove ${CONTAINER}: ${removal.out}`);
  }
  console.log("stand stop requested");
};

const containerHealth = (): string =>
  sh("docker", ["inspect", "-f", "{{.State.Health.Status}}", CONTAINER]).out;

const startEjudge = async (): Promise<void> => {
  if (containerHealth() !== "healthy") {
    sh("docker", ["rm", "-f", CONTAINER]);
    const limits = ["--memory=1g", "--memory-swap=1g", "--cpus=2", "--stop-timeout=30"];
    const publish = ["-p", `127.0.0.1:${String(EJUDGE_PORT)}:80`];
    const run = sh("docker", [
      "run",
      "-d",
      "--name",
      CONTAINER,
      "-e",
      "EJ_CONTEST_SELECT=yes",
      ...limits,
      ...publish,
      IMAGE,
    ]);
    if (!run.isOk) {
      throw new Error(`docker run failed: ${run.out}`);
    }
  }
  await waitFor("eJudge", () => containerHealth() === "healthy");
  const catalog = await fetch(`http://127.0.0.1:${String(EJUDGE_PORT)}/cgi-bin/new-client`);
  const html = await catalog.text();
  if (!catalog.ok || !html.includes("BJ Minimal")) {
    throw new Error("local eJudge did not publish its contest list");
  }
};

const spawnDetached = (spec: Spawn): number => {
  const log = openSync(path.join(STATE, `${spec.log}.log`), "w");
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    detached: true,
    env: { ...env, ...spec.vars },
    stdio: ["ignore", log, log],
  });
  child.unref();
  if (child.pid === undefined) {
    throw new Error(`${spec.command} did not start`);
  }
  return child.pid;
};

const standConfig = (): string => {
  // Next to wrangler.jsonc: wrangler resolves `main` relative to the config file.
  const config = path.join(BACKEND, "wrangler.stand.jsonc");
  const source = readFileSync(path.join(BACKEND, "wrangler.jsonc"), "utf8");
  writeFileSync(config, source.replaceAll(/"limit": \d+/gu, '"limit": 1000'));
  return config;
};

const relayVars = (): string[] => {
  const vars: Record<string, string> = {
    ALLOWANCE_JWT_SECRET: "stand-allowance-secret-not-for-production",
    ALLOWED_ORIGINS: SITE,
    BROWSER_TOKEN_SECRET: "stand-browser-secret-not-for-production",
    EJUDGE_RELAY_TARGETS: EJUDGE_TARGET,
    OPENAI_API_KEY: "stand-unused",
    TELEGRAM_CLIENT_ID: "1",
    TURNSTILE_EXPECTED_HOSTNAMES: "localhost,example.com",
    TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
  };
  return Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`]);
};

const startRelay = async (): Promise<number> => {
  const init = sh("bun", ["run", "scripts/admin.ts", "init-db"], BACKEND);
  if (!init.isOk) {
    throw new Error(`init-db failed: ${init.out}`);
  }
  const args = [
    "wrangler",
    "dev",
    "--config",
    standConfig(),
    "--local",
    // Keep the HTTP loopback origin. Inferring the production route sets a Secure cookie WebKit rejects here.
    "--infer-origin-from-routes=false",
    "--port",
    String(API_PORT),
  ];
  const pid = spawnDetached({
    args: [...args, ...relayVars()],
    command: "bunx",
    cwd: BACKEND,
    log: "relay",
    vars: {},
  });
  remember(pid);
  await waitFor("the relay", async () => {
    const health = await fetch(`${API}/v1/health`);
    return health.ok;
  });
  const refusal = await fetch(`${API}/v1/ejudge/ws/`, { headers: { Origin: SITE } });
  if (refusal.status !== 401) {
    throw new Error(`the relay answered ${String(refusal.status)} without an allowance, not 401`);
  }
  return pid;
};

const startSite = async (): Promise<number> => {
  const pid = spawnDetached({
    args: ["vite", "--host", "localhost", "--port", String(SITE_PORT), "--strictPort"],
    command: "bunx",
    cwd: WEB,
    log: "site",
    vars: {
      VITE_CHAT_API_URL: API,
      VITE_CONTESTS_EJUDGE_ORIGIN: `http://${EJUDGE_TARGET}`,
      VITE_TELEGRAM_CLIENT_ID: "1",
      VITE_TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY,
    },
  });
  remember(pid);
  await waitFor("the site", async () => {
    const page = await fetch(`${SITE}/`);
    return page.ok;
  });
  return pid;
};

const up = async (): Promise<void> => {
  for (const script of ["assets:curl", "assets:runner"]) {
    const prepared = sh("bun", ["run", script], WEB);
    if (!prepared.isOk) {
      throw new Error(prepared.out);
    }
  }
  down();
  console.log("eJudge…");
  await startEjudge();
  console.log("relay (wrangler dev)…");
  await startRelay();
  console.log("site (vite)…");
  await startSite();
  console.log(`
Stand is up (logs: ${STATE}/*.log, stop: bun run dev:contests down)
  course     ${SITE}/aiya/
  contests   ${SITE}/ejudge/
  account    bj-alice / test-only-alice (seed of the better-judge repo, docker/ejudge/seed/manifest.json)
  eJudge     http://${EJUDGE_TARGET}  (container ${CONTAINER})`);
};

if (import.meta.main) {
  try {
    requireProc(startTicks);
    if (Bun.argv[2] === "down") {
      down();
    } else {
      await up();
    }
  } catch (error) {
    console.error(error);
    exit(1);
  }
}
