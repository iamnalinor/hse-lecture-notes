import { DurableObject } from "cloudflare:workers";

import type { Env, FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { alertStaleSources } from "./alert";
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
      const db = new TrackedD1(this.env.DB);
      const fetcher: FetchLike = async (input, init) => await fetch(input, init);
      const now = Date.now();
      await syncGrades(db, { fetcher, now });
      await alertStaleSources(this.env, db, { fetcher, now });
    } finally {
      this.busy = false;
    }
  }
}
