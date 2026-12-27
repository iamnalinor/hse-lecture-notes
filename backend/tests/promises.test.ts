import { describe, expect, test } from "bun:test";

import { orAborted, settled } from "../src/promises";

describe("orAborted", () => {
  test.each(["immediate", "delayed"])(
    "%s cancellation wins over the work result",
    async (timing) => {
      const controller = new AbortController();
      const stopping = orAborted(controller.signal, async () => {
        // With no yield both promises are already settled when the race starts.
        if (timing === "delayed") {
          await Promise.resolve();
        }
        controller.abort(new Error("stopped"));
        return "value";
      });
      await expect(stopping).rejects.toThrow("stopped");
    },
  );

  test("the result wins while the signal is silent", async () => {
    const controller = new AbortController();
    const work = Promise.resolve("value");
    expect(await orAborted(controller.signal, async () => await work)).toBe("value");
  });

  test("an abort stops waiting for work that never settles", async () => {
    const controller = new AbortController();
    const never = new Promise<never>(() => undefined);
    const waiting = orAborted(controller.signal, async () => await never);
    controller.abort(new Error("late"));
    await expect(waiting).rejects.toThrow("late");
  });
});

describe("settled", () => {
  test("a rejection and an absent promise both resolve", async () => {
    const ignored = settled(Promise.reject(new Error("ignored")));
    await expect(ignored).resolves.toBeUndefined();
    await expect(settled(undefined)).resolves.toBeUndefined();
  });
});
