import { expect, mock, test } from "bun:test";

import { requireProc, stopStarted } from "../../../scripts/stand-processes.ts";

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
    { current: (pid) => (pid === 1237 ? undefined : "42"), hasGroup: () => false, kill, warn },
  );
  expect(kill.mock.calls).toEqual([[-1238, "SIGTERM"]]);
  expect(warn).toHaveBeenCalledTimes(7);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("1234"));
});

test("keeps unverified and failed processes for a subsequent stop", () => {
  const unverified = { pid: 1235 };
  const failed = { pid: 1236, startTicks: "42" };
  expect(
    stopStarted([unverified, failed, { pid: 1237, startTicks: "42" }], {
      current: () => "42",
      hasGroup: () => true,
      kill: (pid) => {
        if (pid === -1236) {
          throw new Error("Permission denied");
        }
      },
      warn: mock(() => undefined),
    }),
  ).toEqual([unverified, failed]);
});

test("forgets processes that have ended, even when their pid is taken again", () => {
  const kill = mock(() => undefined);
  expect(
    stopStarted(
      [
        { pid: 1235, startTicks: "42" },
        { pid: 1236, startTicks: "42" },
      ],
      {
        current: (pid) => (pid === 1235 ? undefined : "43"),
        hasGroup: (pid) => pid === 1236,
        kill,
        warn: mock(() => undefined),
      },
    ),
  ).toEqual([]);
  expect(kill).not.toHaveBeenCalled();
});

test("keeps a group that outlived its leader", () => {
  const kill = mock(() => undefined);
  const orphaned = { pid: 1235, startTicks: "42" };
  expect(
    stopStarted([orphaned], {
      current: () => undefined,
      hasGroup: () => true,
      kill,
      warn: mock(() => undefined),
    }),
  ).toEqual([orphaned]);
  expect(kill).not.toHaveBeenCalled();
});

test("refuses to start without readable process identities", () => {
  expect(() => {
    requireProc(() => undefined);
  }).toThrow("/proc");
});
