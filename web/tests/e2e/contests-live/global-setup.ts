/* eslint-disable import-x/no-default-export -- Playwright loads the setup as a default export */
/* eslint-disable security/detect-non-literal-fs-filename -- checks the build output and writes the pid state under .cache/ */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env } from "node:process";
import { fileURLToPath } from "node:url";

import { ejudgePort, previewPort, previewUrl, siteUrl } from "./support/ports.ts";
import {
  isHttpOk,
  isProcessAlive,
  runSync,
  spawnDetached,
  stopTree,
  waitUntil,
} from "./support/processes.ts";

const webDir = fileURLToPath(new URL("../../../", import.meta.url));
const stateDir = path.join(webDir, ".cache", "contests-e2e");
const stateFile = path.join(stateDir, "started.json");

type StartedEntry = { readonly kind: string; readonly pid: number };

/** Same dummy values as the CI e2e job and the stand; nothing real is baked into this test build. */
const buildVars = (): Record<string, string> => ({
  VITE_CHAT_API_URL: "https://chat.example.test",
  // The contests CI job builds with the stand origin: the built adapter gets the same test origin.
  VITE_CONTESTS_EJUDGE_ORIGIN: `http://lvh.me:${String(ejudgePort)}`,
  VITE_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  VITE_TELEGRAM_CLIENT_ID: "1",
});

const standImage = (): string => env["STAND_EJUDGE_IMAGE"] ?? "better-judge-ejudge:3.14.0";

const standContainerImage = (): string => {
  const out = runSync({
    args: ["inspect", "-f", "{{.Config.Image}}", "hse-contests-ejudge"],
    command: "docker",
    cwd: webDir,
  });
  return out.isOk ? out.out : "";
};

const ensureBuild = (): void => {
  // The lecture and lazy-boundary checks run against a production build; the ordinary CI e2e job
  // builds the same way, so the contests job reuses that step's output.
  if (existsSync(path.join(webDir, "dist", "offline-manifest.json"))) {
    return;
  }
  process.stdout.write("contests E2E: building the site (bun run build)…\n");
  const built = runSync({ args: ["run", "build"], command: "bun", cwd: webDir, vars: buildVars() });
  if (!built.isOk) {
    throw new Error(`bun run build failed:\n${built.out.slice(-4000)}`);
  }
};

const ensurePreview = async (started: StartedEntry[]): Promise<void> => {
  if (await isHttpOk(previewUrl)) {
    return;
  }
  started.push({
    kind: "preview",
    pid: spawnDetached({
      args: [
        "vite",
        "preview",
        "--host",
        "localhost",
        "--port",
        String(previewPort),
        "--strictPort",
      ],
      command: "bunx",
      cwd: webDir,
      log: "preview",
    }),
  });
  await waitUntil("the production preview", () => isHttpOk(previewUrl), 60);
};

const ensureStand = async (started: StartedEntry[]): Promise<void> => {
  if (await isHttpOk(siteUrl)) {
    // A reused stand must still be the version this run tests.
    const reused = standContainerImage();
    if (reused !== "" && reused !== standImage()) {
      throw new Error(
        `the running stand serves ${reused}, but these tests expect ${standImage()}; ` +
          "restart the stand with STAND_EJUDGE_IMAGE set to match",
      );
    }
    return;
  }
  // The stand script owns the fixed container name: starting it would stop any foreign stand first.
  const running = standContainerImage();
  if (running !== "" && running !== standImage()) {
    throw new Error(
      `a stand container with ${running} is already running, but these tests expect ${standImage()}; ` +
        "stop it (`bun run dev:contests down` from its checkout) or set STAND_EJUDGE_IMAGE to match",
    );
  }
  if (running !== "") {
    throw new Error(
      "a contests stand container is already running but its site is down; " +
        "stop it (`bun run dev:contests down` from its checkout) so the tests can raise a fresh one",
    );
  }
  const standPid = spawnDetached({
    args: ["run", "dev:contests"],
    command: "bun",
    cwd: webDir,
    log: "stand",
    vars: { STAND_EJUDGE_PORT: String(ejudgePort), STAND_EJUDGE_IMAGE: standImage() },
  });
  started.push({ kind: "stand", pid: standPid });
  // The stand script exits once docker eJudge, the relay Worker and the site are all up.
  const standState = { exitedEarly: false };
  await waitUntil(
    "the contests stand",
    async () => {
      if (await isHttpOk(siteUrl)) {
        return true;
      }
      if (!isProcessAlive(standPid)) {
        if (await isHttpOk(siteUrl)) {
          return true;
        }
        standState.exitedEarly = true;
        return true;
      }
      return false;
    },
    300,
  );
  if (!standState.exitedEarly) {
    return;
  }
  const logPath = path.join(stateDir, "stand.log");
  const tail = existsSync(logPath) ? readFileSync(logPath, "utf8").slice(-4000) : "";
  throw new Error(`bun run dev:contests exited before the stand came up:\n${tail}`);
};

const stopStarted = (started: StartedEntry[]): void => {
  for (const entry of started) {
    stopTree(entry.pid);
  }
  if (started.some((entry) => entry.kind === "stand")) {
    runSync({ args: ["run", "dev:contests", "down"], command: "bun", cwd: webDir });
  }
};

export default async function globalSetup(): Promise<void> {
  mkdirSync(stateDir, { recursive: true });
  const started: StartedEntry[] = [];
  try {
    ensureBuild();
    await ensurePreview(started);
    await ensureStand(started);
  } catch (error) {
    stopStarted(started);
    throw error;
  }
  writeFileSync(stateFile, JSON.stringify(started));
}

/* eslint-enable import-x/no-default-export -- paired with the disable above */
/* eslint-enable security/detect-non-literal-fs-filename -- paired with the disable above */
