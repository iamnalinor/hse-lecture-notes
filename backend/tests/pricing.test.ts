import { describe, expect, test } from "bun:test";

import { TrackedD1 } from "../src/db";
import {
  computeRoundCostMicros,
  estimateUncertainRoundCostMicros,
  resolveModelRoute,
} from "../src/pricing";
import { loadPolicy } from "../src/quotas/policy";
import { SqliteD1Shim } from "./support/d1";

describe("pricing", () => {
  test("computes Terra and Luna costs with $0.125/1M Luna Cache Write", async () => {
    const db = new TrackedD1(new SqliteD1Shim().asD1());
    const { buckets } = await loadPolicy(db);
    const low = resolveModelRoute(buckets.low);
    const high = resolveModelRoute(buckets.high);
    // 1M uncached + 1M cached + 1M cache_write + 1M output
    const lunaCost = computeRoundCostMicros(low, {
      inputTokens: 3_000_000,
      cachedTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
      outputTokens: 1_000_000,
    });
    // $0.10 + $0.01 + $0.125 + $0.50 = $0.735 = 735_000 micros
    expect(lunaCost).toBe(735_000);

    const terraCost = computeRoundCostMicros(high, {
      inputTokens: 3_000_000,
      cachedTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
      outputTokens: 1_000_000,
    });
    // $1.00 + $0.05 + $1.25 + $5.00 = $7.30 = 7_300_000 micros
    expect(terraCost).toBe(7_300_000);

    // Uncertain cost floor is strictly positive
    expect(estimateUncertainRoundCostMicros(low, 6000, 300)).toBeGreaterThanOrEqual(1_000);
  });
});
