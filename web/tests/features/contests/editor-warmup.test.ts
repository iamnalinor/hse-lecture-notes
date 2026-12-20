import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type EditorWarmup,
  scheduleEditorWarmup,
  warmupContestEditor,
} from "#web/features/contests/editor-warmup.ts";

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
  it("loads the editor and then the runners one by one on any eJudge screen", async () => {
    const { options, preload } = setup();
    await warmupContestEditor(options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp", "python"]);
  });

  it("keeps the toolchains for an explicit run on a metered connection", async () => {
    const { options, preload } = setup({ canDownload: () => false });
    await warmupContestEditor(options);
    expect(options.preloadMonaco).toHaveBeenCalledOnce();
    expect(preload).not.toHaveBeenCalled();
  });

  it("does nothing in a hidden tab and stops when leaving eJudge", async () => {
    const hidden = setup({ isHidden: () => true });
    await warmupContestEditor(hidden.options);
    expect(hidden.options.preloadMonaco).not.toHaveBeenCalled();

    const controller = new AbortController();
    const { options, preload } = setup({ signal: controller.signal });
    preload.mockImplementationOnce(async () => {
      controller.abort();
      await Promise.resolve();
    });
    await warmupContestEditor(options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("stops before the next runner once the connection becomes metered", async () => {
    let isUnmetered = true;
    const { options, preload } = setup({ canDownload: () => isUnmetered });
    preload.mockImplementationOnce(async () => {
      isUnmetered = false;
      await Promise.resolve();
    });
    await warmupContestEditor(options);
    expect(preload.mock.calls.map(([family]) => family)).toEqual(["cpp"]);
  });

  it("goes on to the next runner when one fails", async () => {
    const { options, preload } = setup();
    preload.mockRejectedValueOnce(new Error("offline"));
    await warmupContestEditor(options);
    expect(preload).toHaveBeenCalledTimes(2);
  });
});

describe("background editor downloads", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lets pending eJudge queries finish before starting downloads", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const start = vi.fn();
    let isBusy = true;
    scheduleEditorWarmup(() => isBusy, start);
    vi.advanceTimersByTime(600);
    expect(start).not.toHaveBeenCalled();
    isBusy = false;
    vi.advanceTimersByTime(200);
    expect(start).toHaveBeenCalledOnce();
  });

  it("bounds the wait for busy screens and cancels pending retries on exit", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const start = vi.fn();
    const cancel = scheduleEditorWarmup(() => true, start);
    vi.advanceTimersByTime(400);
    cancel();
    vi.advanceTimersByTime(5000);
    expect(start).not.toHaveBeenCalled();
    scheduleEditorWarmup(() => true, start);
    vi.advanceTimersByTime(5000);
    expect(start).toHaveBeenCalledOnce();
  });
});
