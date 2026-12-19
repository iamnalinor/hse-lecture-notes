import { describe, expect, it, vi } from "vitest";

import { type EditorWarmup, warmupProblemEditor } from "#web/features/contests/editor-warmup.ts";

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
  it("leaves the catalog and the lists without the editor and the toolchains", async () => {
    const { options, preload } = setup();
    await warmupProblemEditor(false, options);
    expect(options.preloadMonaco).not.toHaveBeenCalled();
    expect(preload).not.toHaveBeenCalled();
  });

  it("loads the editor and then the runners one by one on a problem screen", async () => {
    const { options, preload } = setup();
    await warmupProblemEditor(true, options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp", "python"]);
  });

  it("keeps the toolchains for an explicit run on a metered connection", async () => {
    const { options, preload } = setup({ canDownload: () => false });
    await warmupProblemEditor(true, options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload).not.toHaveBeenCalled();
  });

  it("does nothing in a hidden tab and stops when the screen closes", async () => {
    const hidden = setup({ isHidden: () => true });
    await warmupProblemEditor(true, hidden.options);
    expect(hidden.options.preloadMonaco).not.toHaveBeenCalled();

    const controller = new AbortController();
    const { options, preload } = setup({ signal: controller.signal });
    preload.mockImplementationOnce(async () => {
      controller.abort();
      await Promise.resolve();
    });
    await warmupProblemEditor(true, options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("stops before the next runner once the connection becomes metered", async () => {
    let isUnmetered = true;
    const { options, preload } = setup({ canDownload: () => isUnmetered });
    preload.mockImplementationOnce(async () => {
      isUnmetered = false;
      await Promise.resolve();
    });
    await warmupProblemEditor(true, options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("goes on to the next runner when one fails", async () => {
    const { options, preload } = setup();
    preload.mockRejectedValueOnce(new Error("offline"));
    await warmupProblemEditor(true, options);
    expect(preload).toHaveBeenCalledTimes(2);
  });
});
