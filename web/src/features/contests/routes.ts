import type { RouteObject } from "react-router";

type Screen =
  | "ContestsView"
  | "LoginView"
  | "NotFoundView"
  | "ProblemWorkspace"
  | "RunDetailView"
  | "RunsView"
  | "StandingsView";

const screen = (pick: Screen) => async () => {
  const screens = await import("./screens.ts");
  return { Component: screens[pick] };
};

/**
The section's screens, declared here and not in the lazy layout: a lazy route may not bring `children`, so only
the screen's code is lazy. The patterns are Better Judge's own (`CONTEST_ROUTE_PATTERNS`); a test keeps the lists equal.
*/
export const contestScreens = (): RouteObject[] => [
  { index: true, lazy: screen("ContestsView") },
  { lazy: screen("LoginView"), path: "login" },
  { lazy: screen("ProblemWorkspace"), path: ":contestId/:problemId?" },
  { lazy: screen("RunsView"), path: ":contestId/runs" },
  { lazy: screen("RunDetailView"), path: ":contestId/runs/:runId" },
  { lazy: screen("StandingsView"), path: ":contestId/standings" },
  { lazy: screen("NotFoundView"), path: "*" },
];
