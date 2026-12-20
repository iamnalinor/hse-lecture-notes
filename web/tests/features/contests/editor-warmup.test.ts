import { describe, expect, it, vi } from "vitest";

import { type EditorWarmup, warmupContestEditor } from "#web/features/contests/editor-warmup.ts";

const setup = (overrides: Partial<EditorWarmup> = {}) => {
  const preload = vi.fn<EditorWarmup["runner"]["preload"]>(async () => {
    await Promise.resolve();
  });
  const options: EditorWarmup = {
    runner: { preload },
    preloadMonaco: vi.fn(),
    canDownload: () => true,
    isHidden: () => false,
    signal: new AbortController().signal,
    ...overrides,
  };
  return { options, preload };
};

describe("editor warmup", () => {
  it.each([true, false])(
    "loads the editor but not the toolchains on the catalog and the lists (downloads allowed: %s)",
    async (isAllowed) => {
      const { options, preload } = setup({ canDownload: () => isAllowed });
      await warmupContestEditor(false, options);
      expect(options.preloadMonaco).toHaveBeenCalledOnce();
      expect(preload).not.toHaveBeenCalled();
    },
  );

  it("loads the editor and then the runners one by one on the login and problem screens", async () => {
    const { options, preload } = setup();
    await warmupContestEditor(true, options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp", "python"]);
  });

  it("keeps the toolchains for an explicit run on a metered connection", async () => {
    const { options, preload } = setup({ canDownload: () => false });
    await warmupContestEditor(true, options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload).not.toHaveBeenCalled();
  });

  it("does nothing in a hidden tab and stops when the screen closes", async () => {
    const hidden = setup({ isHidden: () => true });
    await warmupContestEditor(true, hidden.options);
    expect(hidden.options.preloadMonaco).not.toHaveBeenCalled();

    const controller = new AbortController();
    const { options, preload } = setup({ signal: controller.signal });
    preload.mockImplementationOnce(async () => {
      controller.abort();
      await Promise.resolve();
    });
    await warmupContestEditor(true, options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("stops before the next runner once the connection becomes metered", async () => {
    let isUnmetered = true;
    const { options, preload } = setup({ canDownload: () => isUnmetered });
    preload.mockImplementationOnce(async () => {
      isUnmetered = false;
      await Promise.resolve();
    });
    await warmupContestEditor(true, options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("goes on to the next runner when one fails", async () => {
    const { options, preload } = setup();
    preload.mockRejectedValueOnce(new Error("offline"));
    await warmupContestEditor(true, options);
    expect(preload).toHaveBeenCalledTimes(2);
  });
});
