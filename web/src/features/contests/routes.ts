import type { RouteObject } from "react-router";

import { createElement, lazy } from "react";

import type * as ContestScreens from "./screens.tsx";

type Screen =
  | "ContestsView"
  | "LoginView"
  | "NotFoundView"
  | "ProblemWorkspace"
  | "RunDetailView"
  | "RunsView"
  | "StandingsView";

const screens: { current?: typeof ContestScreens } = {};

const screen = (pick: Screen) =>
  lazy(async () => {
    screens.current ??= await import("./screens.tsx");
    return { default: screens.current[pick] };
  });

const LazyStandings = screen("StandingsView");
// Within eJudge the shared screen chunk is already loaded. Mount the table route directly
// so the router's transition cannot keep the old workspace behind a new lazy wrapper.
const StandingsRoute = () => createElement(screens.current?.StandingsView ?? LazyStandings);

export const contestScreens = (): RouteObject[] => [
  { index: true, Component: screen("ContestsView") },
  { Component: screen("LoginView"), path: "login" },
  { Component: screen("ProblemWorkspace"), path: ":contestId/:problemId?" },
  { Component: screen("RunsView"), path: ":contestId/runs" },
  { Component: screen("RunDetailView"), path: ":contestId/runs/:runId" },
  { Component: StandingsRoute, path: ":contestId/standings" },
  { Component: screen("NotFoundView"), path: "*" },
];
