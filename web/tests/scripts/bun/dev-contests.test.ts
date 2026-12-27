import { expect, mock, test } from "bun:test";

import { stopStarted } from "../../../scripts/dev-contests.ts";

test("signals only a positive group with a verified start time", () => {
  const kill = mock<(pid: number, signal: string) => void>(() => undefined);
  const warn = mock(() => undefined);
  stopStarted(
    [
      1234,
      { pid: 1235 },
      { pid: 0, startTicks: "42" },
      { pid: -3, startTicks: "42" },
      { pid: 1, startTicks: "42" },
      { pid: 1236, startTicks: "41" },
      { pid: 1237, startTicks: "42" },
      { pid: 1238, startTicks: "42" },
    ],
    { current: (pid) => (pid === 1237 ? undefined : "42"), kill, warn },
  );
  expect(kill.mock.calls).toEqual([[-1238, "SIGTERM"]]);
  expect(warn).toHaveBeenCalledTimes(7);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("1234"));
});
