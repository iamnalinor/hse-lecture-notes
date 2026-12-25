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
import { readFileSync } from "node:fs";

import type { ServicePolicy } from "../src/types";

import initialPolicy from "../policy.json";
import { isNonEmpty } from "../src/text";
import { gradeSourcesSql, parseGradeSources } from "./admin-grades";
import { validatePolicy, validatePolicyPatch, withoutRetiredFields } from "./admin-policy";
import { assignmentSql, parseTelegramIds, rosterSql } from "./admin-tiers";

const DB_NAME = "hse-lecture-notes";

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function runD1(args: string[], isRemote: boolean): void {
  const target = isRemote ? "--remote" : "--local";
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the admin runs the repository's own wrangler
  const proc = spawnSync("bunx", ["wrangler", "d1", ...args, target], {
    cwd: new URL("..", import.meta.url).pathname,
    stdio: "inherit",
  });
  if (proc.error !== undefined) {
    throw proc.error;
  }
  if (proc.status !== 0) {
    process.exit(proc.status ?? 1);
  }
}

function runD1Sql(sql: string, isRemote: boolean): void {
  runD1(["execute", DB_NAME, "--command", sql], isRemote);
}

function initializeDatabase(isRemote: boolean): void {
  runD1(["migrations", "apply", DB_NAME], isRemote);
  runD1Sql(
    `INSERT INTO service_config (key, value_json, updated_at)
VALUES ('policy', ${sqlString(JSON.stringify(initialPolicy satisfies ServicePolicy))}, ${Date.now()})
ON CONFLICT(key) DO NOTHING`,
    isRemote,
  );
}

function queryD1(sql: string, isRemote: boolean): Record<string, null | string>[] {
  const result = spawnSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the admin runs the repository's own wrangler
    "bunx",
    [
      "wrangler",
      "d1",
      "execute",
      DB_NAME,
      isRemote ? "--remote" : "--local",
      "--json",
      "--command",
      sql,
    ],
    { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" },
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(isNonEmpty(result.stderr) ? result.stderr : "Wrangler D1 query failed");
  }
  const [first] = JSON.parse(result.stdout) as [{ results: Record<string, null | string>[] }];
  return first.results;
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
    const patch = sqlString(JSON.stringify(raw));
    const candidate = queryD1(
      `SELECT value_json AS previous,
      json_patch(COALESCE(value_json, ${sqlString(JSON.stringify(initialPolicy))}), ${patch}) AS merged
      FROM (SELECT (SELECT value_json FROM service_config WHERE key = 'policy') AS value_json)`,
      isRemote,
    )[0];
    if (!isNonEmpty(candidate?.merged)) {
      throw new Error("Unable to read current policy");
    }
    const merged = withoutRetiredFields(JSON.parse(candidate.merged) as ServicePolicy);
    validatePolicy(merged);
    const value = sqlString(JSON.stringify(merged));
    const sql =
      candidate.previous === null || candidate.previous === undefined
        ? `INSERT INTO service_config(key, value_json, updated_at) VALUES ('policy', ${value}, ${now})
          ON CONFLICT DO NOTHING RETURNING key`
        : `UPDATE service_config SET value_json = ${value}, updated_at = ${now}
          WHERE key = 'policy' AND value_json = ${sqlString(candidate.previous)} RETURNING key`;
    if (queryD1(sql, isRemote).length === 0) {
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
    runD1Sql(rosterSql(ids, now), isRemote);
    console.log(`Synced ${ids.length} student roster entries; manual tiers preserved.`);
    return;
  }

  if (cmd === "set-tier") {
    if (!isNonEmpty(args[1]) || !isNonEmpty(args[2])) {
      throw new Error(
        "Usage: set-tier <telegram-id> <default|student|extended> [--note <note>] [--remote]",
      );
    }
    runD1Sql(assignmentSql(args[1], args[2], now, getFlag(args, "--note")), isRemote);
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
    runD1Sql(gradeSourcesSql(sources), isRemote);
    console.log(`Saved ${sources.length} grade sources.`);
    return;
  }

  if (cmd === "status") {
    const sql = `SELECT tier, COUNT(*) AS accounts FROM telegram_account_tiers GROUP BY tier;
SELECT global_reserved_micros, guest_reserved_micros FROM budget_reserves WHERE id = 1;
SELECT key, updated_at FROM service_config;
SELECT id, checked_at, succeeded_at, error FROM grade_sources;`;
    runD1Sql(sql, isRemote);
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
