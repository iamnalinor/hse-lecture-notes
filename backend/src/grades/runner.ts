import { DurableObject } from "cloudflare:workers";

import type { Env } from "../types";

import { TrackedD1 } from "../db";
import { syncGrades } from "./sync";

/** Reads the sheets with the 30 s CPU budget of a Durable Object: a cron has 10 ms on the Free plan. */
export class GradesSync extends DurableObject<Env> {
  private busy = false;

  async poll(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      await syncGrades(new TrackedD1(this.env.DB), {
        fetcher: async (input, init) => await fetch(input, init),
        now: Date.now(),
      });
    } finally {
      this.busy = false;
    }
  }
}
