/* eslint-disable import-x/no-default-export -- Playwright loads the teardown as a default export */
/* eslint-disable security/detect-non-literal-fs-filename -- reads the pid state file under .cache/ */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runSync, stopTree } from "./support/processes.ts";

const webDir = fileURLToPath(new URL("../../../", import.meta.url));
const stateFile = path.join(webDir, ".cache", "contests-e2e", "started.json");

export default function globalTeardown(): void {
  type StartedEntry = { readonly kind: string; readonly pid: number };
  if (!existsSync(stateFile)) {
    return;
  }
  const started = JSON.parse(readFileSync(stateFile, "utf8")) as StartedEntry[];
  if (started.some((entry) => entry.kind === "stand")) {
    runSync({ args: ["run", "dev:contests", "down"], command: "bun", cwd: webDir });
  }
  const previews = started.filter((entry) => entry.kind === "preview");
  for (const entry of previews) {
    stopTree(entry.pid);
  }
  // Keep the build around for the next run; the rest is per-run state.
  rmSync(stateFile, { force: true });
  writeFileSync(path.join(path.dirname(stateFile), ".keep"), "");
}

/* eslint-enable import-x/no-default-export -- paired with the disable above */
/* eslint-enable security/detect-non-literal-fs-filename -- paired with the disable above */
