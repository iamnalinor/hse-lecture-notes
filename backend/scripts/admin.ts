#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
/**
Local admin CLI for managing D1 configuration
directly via Wrangler / CLOUDFLARE_API_TOKEN (no public admin HTTP endpoints).
Usage:
  bun run scripts/admin.ts init-db [--remote]
  bun run scripts/admin.ts set-policy <path-to-policy.json> [--remote]
  bun run scripts/admin.ts sync-telegram-accounts <path-to-ids.txt> [--remote]
  bun run scripts/admin.ts set-tier <telegram-id> <default|student|extended> [--remote]
  bun run scripts/admin.ts set-grade-sources <path-to-sources.json> [--remote]
  bun run scripts/admin.ts status [--remote]
*/
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ServicePolicy } from "../src/types";

import initialPolicy from "../policy.json";
import { isNonEmpty } from "../src/text";
import { gradeSourcesSql, parseGradeSources } from "./admin-grades";
import {
  mergePatch,
  validatePolicy,
  validatePolicyPatch,
  withoutRetiredFields,
} from "./admin-policy";
import { assignmentSql, parseTelegramIds, rosterSql } from "./admin-tiers";

const DB_NAME = "hse-lecture-notes";

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Runs `wrangler d1`. Arguments are visible to every process of the machine, so private values never go there. */
function wranglerD1(args: string[], isRemote: boolean, stdout: "inherit" | "pipe"): string {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the admin runs the repository's own wrangler
  const proc = spawnSync("bunx", ["wrangler", "d1", ...args, isRemote ? "--remote" : "--local"], {
    cwd: new URL("..", import.meta.url).pathname,
    encoding: "utf8",
    stdio: ["inherit", stdout, "inherit"],
  });
  if (proc.error !== undefined) {
    throw proc.error;
  }
  if (proc.status !== 0) {
    throw new Error(`Wrangler exited with code ${proc.status}`);
  }
  return stdout === "pipe" ? proc.stdout : "";
}

/** Executes SQL with private values from a file only its owner can read. Wrangler shows no rows of a file. */
function writeD1(sql: string, isRemote: boolean): void {
  const directory = mkdtempSync(path.join(tmpdir(), "hse-admin-"));
  try {
    const file = path.join(directory, "statement.sql");
    writeFileSync(file, sql, { mode: 0o600 });
    wranglerD1(["execute", DB_NAME, "--yes", "--file", file], isRemote, "inherit");
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

function readPolicy(isRemote: boolean): null | string {
  const sql = "SELECT value_json FROM service_config WHERE key = 'policy'";
  const output = wranglerD1(["execute", DB_NAME, "--json", "--command", sql], isRemote, "pipe");
  const [first] = JSON.parse(output) as [{ results: { value_json: string }[] }];
  return first.results[0]?.value_json ?? null;
}

function initializeDatabase(isRemote: boolean): void {
  validatePolicy(initialPolicy);
  wranglerD1(["migrations", "apply", DB_NAME], isRemote, "inherit");
  writeD1(
    `INSERT INTO service_config (key, value_json, updated_at)
VALUES ('policy', ${sqlString(JSON.stringify(initialPolicy satisfies ServicePolicy))}, ${Date.now()})
ON CONFLICT(key) DO NOTHING;`,
    isRemote,
  );
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  return idx === -1 ? undefined : args[idx + 1];
}

function main(): void {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === "--help" || cmd === "-h" || !isNonEmpty(cmd)) {
    console.log(`Commands:
  init-db [--remote]
    Applies the schema and initializes missing service policy.
  set-policy <policy.json> [--remote]
    Merges and writes service_config['policy'].
  sync-telegram-accounts <ids.txt> [--remote]
    Syncs student roster assignments; preserves manual assignments.
  set-tier <telegram-id> <default|student|extended> [--note <note>] [--remote]
    Assigns a tier; default removes the override.
  set-grade-sources <sources.json> [--remote]
    Replaces the list of sheets with marks. Keep the file out of the repository.
  status [--remote]
    Shows policy timestamps and assigned tier counts.`);
    return;
  }

  const isRemote = args.includes("--remote");
  if (cmd === "init-db") {
    initializeDatabase(isRemote);
    return;
  }

  const now = Date.now();

  if (cmd === "set-policy") {
    const file = args[1];
    if (!isNonEmpty(file) || file.startsWith("--")) {
      console.error("Usage: set-policy <policy.json> [--remote]");
      process.exit(1);
    }
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    validatePolicyPatch(raw);
    const previous = readPolicy(isRemote);
    const current: unknown = previous === null ? initialPolicy : JSON.parse(previous);
    const merged = withoutRetiredFields(mergePatch(current, raw) as ServicePolicy);
    validatePolicy(merged);
    const next = JSON.stringify(merged);
    writeD1(
      previous === null
        ? `INSERT INTO service_config(key, value_json, updated_at) VALUES ('policy', ${sqlString(next)}, ${now})
          ON CONFLICT DO NOTHING;`
        : `UPDATE service_config SET value_json = ${sqlString(next)}, updated_at = ${now}
          WHERE key = 'policy' AND value_json = ${sqlString(previous)};`,
      isRemote,
    );
    if (readPolicy(isRemote) !== next) {
      throw new Error("Policy changed concurrently. Run set-policy again.");
    }
    console.log("Policy updated successfully.");
    return;
  }

  if (cmd === "sync-telegram-accounts") {
    const file = args[1];
    if (!isNonEmpty(file) || file.startsWith("--")) {
      console.error("Usage: sync-telegram-accounts <ids.txt> [--remote]");
      process.exit(1);
    }
    const ids = parseTelegramIds(readFileSync(file, "utf8"));
    writeD1(rosterSql(ids, now), isRemote);
    console.log(`Synced ${ids.length} student roster entries; manual tiers preserved.`);
    return;
  }

  if (cmd === "set-tier") {
    if (!isNonEmpty(args[1]) || !isNonEmpty(args[2])) {
      throw new Error(
        "Usage: set-tier <telegram-id> <default|student|extended> [--note <note>] [--remote]",
      );
    }
    writeD1(assignmentSql(args[1], args[2], now, getFlag(args, "--note")), isRemote);
    console.log("Account tier updated.");
    return;
  }

  if (cmd === "set-grade-sources") {
    const file = args[1];
    if (!isNonEmpty(file) || file.startsWith("--")) {
      console.error("Usage: set-grade-sources <sources.json> [--remote]");
      process.exit(1);
    }
    const sources = parseGradeSources(readFileSync(file, "utf8"));
    writeD1(gradeSourcesSql(sources), isRemote);
    console.log(`Saved ${sources.length} grade sources.`);
    return;
  }

  if (cmd === "status") {
    const sql = `SELECT tier, COUNT(*) AS accounts FROM telegram_account_tiers GROUP BY tier;
SELECT global_reserved_micros, guest_reserved_micros FROM budget_reserves WHERE id = 1;
SELECT key, updated_at FROM service_config;
SELECT id, checked_at, succeeded_at, error FROM grade_sources;`;
    wranglerD1(["execute", DB_NAME, "--command", sql], isRemote, "inherit");
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
