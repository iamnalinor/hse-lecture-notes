import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToday } from "#web/shared/ui/today.ts";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-10-24T20:59:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useToday", () => {
  it("turns to the next day at midnight in Moscow, every night", () => {
    const { result } = renderHook(useToday);
    expect(result.current).toBe("2026-10-24");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe("2026-10-25");
    act(() => {
      vi.advanceTimersByTime(24 * 3_600_000);
    });
    expect(result.current).toBe("2026-10-26");
  });

  it("catches up when the reader comes back to a tab whose timers slept", () => {
    const { result } = renderHook(useToday);
    vi.setSystemTime(new Date("2026-10-26T09:00:00Z"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2026-10-26");
  });
});
