import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type HeaderMode, useHeaderMode } from "#web/shared/layout/morph/use-header-mode.ts";
import { MORPH_TIMING } from "#web/shared/layout/morph/variants.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const { enterMs, leaveMs } = MORPH_TIMING.slide;

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe("useHeaderMode", () => {
  it("starts in the wanted mode without animating", () => {
    const { result } = renderHook(() => useHeaderMode("contests", "slide", vi.fn()));
    expect(result.current).toEqual({ mode: "contests", phase: "idle" });
  });

  it("lets the old controls leave, swaps, then lets the new ones enter", async () => {
    const onSwap = vi.fn();
    const { rerender, result } = renderHook(
      ({ target }: { target: HeaderMode }) => useHeaderMode(target, "slide", onSwap),
      { initialProps: { target: "site" } },
    );
    rerender({ target: "contests" });
    expect(result.current).toEqual({ mode: "site", phase: "leaving" });
    expect(onSwap).not.toHaveBeenCalled();

    await advance(leaveMs);
    expect(onSwap).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ mode: "contests", phase: "entering" });

    await advance(enterMs);
    expect(result.current).toEqual({ mode: "contests", phase: "idle" });
  });

  it("does not swap when the reader turns back while the old controls leave", async () => {
    const onSwap = vi.fn();
    const { rerender, result } = renderHook(
      ({ target }: { target: HeaderMode }) => useHeaderMode(target, "slide", onSwap),
      { initialProps: { target: "site" } },
    );
    rerender({ target: "contests" });
    rerender({ target: "site" });
    await advance(leaveMs + enterMs);
    expect(onSwap).not.toHaveBeenCalled();
    expect(result.current).toEqual({ mode: "site", phase: "idle" });
  });
});
