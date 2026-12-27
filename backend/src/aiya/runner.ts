import { DurableObject } from "cloudflare:workers";

import type { Env, FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { alertFailingGroups } from "./alert";
import { contestSolutions } from "./contest-solutions/client";
import { GROUPS } from "./source";
import { synchronize } from "./sync";

export const HOMEWORK_CRON = "1,6,11,16,21,26,31,36,41,46,51,56 * * * *";

const fetcher: FetchLike = async (input, init) => await fetch(input, init);

export class HomeworkSync extends DurableObject<Env> {
  private busy = false;

  private async recordSize(time: number, size: number): Promise<void> {
    const day = Math.floor(time / 86_400_000);
    const history = (await this.ctx.storage.get<{ day: number; size: number }[]>("sizes")) ?? [];
    if (history.at(-1)?.day === day) {
      return;
    }
    const week = history.filter((sample) => sample.day >= day - 7);
    const start = week[0];
    const daily = start === undefined ? 0 : (size - start.size) / (day - start.day);
    const daysLeft = daily > 0 ? Math.floor((500_000_000 - size) / daily) : null;
    const shouldWarn = size >= 400_000_000 || (daysLeft !== null && daysLeft < 30);
    logEvent(shouldWarn ? "warn" : "info", "aiya_database_size", { size, daily, daysLeft });
    await this.ctx.storage.put("sizes", [...week, { day, size }]);
  }

  private async synchronize(now: number): Promise<number | undefined> {
    const { failed, size } = await synchronize(this.env.DB, contestSolutions(fetcher));
    const owner = { db: new TrackedD1(this.env.DB), env: this.env, storage: this.ctx.storage };
    await alertFailingGroups(owner, failed, { fetcher, now });
    if (failed.length === GROUPS.length) {
      throw new Error("No AIYA group pages available");
    }
    return size;
  }

  async poll(scheduledTime: number): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      const lastRun = await this.ctx.storage.get<number>("lastRun");
      if (lastRun !== undefined && scheduledTime <= lastRun) {
        return;
      }
      const size = await this.synchronize(scheduledTime);
      if (size !== undefined) {
        await this.recordSize(scheduledTime, size);
      }
      await this.ctx.storage.put("lastRun", scheduledTime);
    } finally {
      this.busy = false;
    }
  }
}
