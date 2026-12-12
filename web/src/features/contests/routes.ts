import type { RouteObject } from "react-router";

/**
The section's screens, declared statically (a lazy route may not return `children`): only the screen code is
lazy. The patterns are Better Judge's own `CONTEST_ROUTE_PATTERNS`; a test keeps the two lists equal.
*/
type Screen =
  | "ContestsView"
  | "NotFoundView"
  | "ProblemWorkspace"
  | "RunDetailView"
  | "RunsView"
  | "StandingsView";

const screen = (pick: Screen) => async () => {
  const screens = await import("./screens.ts");
  return { Component: screens[pick] };
};

export const contestScreens = (): RouteObject[] => [
  { index: true, lazy: screen("ContestsView") },
  { lazy: async () => await import("./login-route.tsx"), path: "login" },
  { lazy: screen("ProblemWorkspace"), path: ":contestId/:problemId?" },
  { lazy: screen("RunsView"), path: ":contestId/runs" },
  { lazy: screen("RunDetailView"), path: ":contestId/runs/:runId" },
  { lazy: screen("StandingsView"), path: ":contestId/standings" },
  { lazy: screen("NotFoundView"), path: "*" },
];
