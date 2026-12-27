import { describe, expect, test } from "bun:test";

import { orAborted, settled } from "../src/promises";

/** The call of `orAborted` starts with the work, as in the service. */
const started = async (): Promise<void> => {
  await Promise.resolve();
};

describe("orAborted", () => {
  test("a signal that the work aborts at once wins over the result of the work", async () => {
    const controller = new AbortController();
    const stopping = orAborted(controller.signal, async () => {
      await started();
      controller.abort(new Error("stopped"));
      return "value";
    });
    await expect(stopping).rejects.toThrow("stopped");
  });

  test("the result wins while the signal is silent", async () => {
    const controller = new AbortController();
    expect(
      await orAborted(controller.signal, async () => {
        await started();
        return "value";
      }),
    ).toBe("value");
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
