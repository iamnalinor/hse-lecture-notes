import type { RouteObject } from "react-router";

import { lazy } from "react";

type Screen =
  | "ContestsView"
  | "LoginView"
  | "NotFoundView"
  | "ProblemWorkspace"
  | "RunDetailView"
  | "RunsView"
  | "StandingsView";

const screen = (pick: Screen) =>
  lazy(async () => {
    const screens = await import("./screens.tsx");
    return { default: screens[pick] };
  });

export const contestScreens = (): RouteObject[] => [
  { index: true, Component: screen("ContestsView") },
  { Component: screen("LoginView"), path: "login" },
  { Component: screen("ProblemWorkspace"), path: ":contestId/:problemId?" },
  { Component: screen("RunsView"), path: ":contestId/runs" },
  { Component: screen("RunDetailView"), path: ":contestId/runs/:runId" },
  { Component: screen("StandingsView"), path: ":contestId/standings" },
  { Component: screen("NotFoundView"), path: "*" },
];
