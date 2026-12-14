import type { RouteObject } from "react-router";

import { type ComponentType, createElement, lazy } from "react";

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

export const preloadContestScreens = async () =>
  (screens.current ??= await import("./screens.tsx"));

const screen = (pick: Screen) => {
  const LazyScreen = lazy(async () => {
    const loaded = await preloadContestScreens();
    return { default: loaded[pick] };
  });
  return () => {
    const Component: ComponentType = screens.current?.[pick] ?? LazyScreen;
    return createElement(Component);
  };
};

export const contestScreens = (): RouteObject[] => [
  { index: true, Component: screen("ContestsView") },
  { Component: screen("LoginView"), path: "login" },
  { Component: screen("ProblemWorkspace"), path: "contest/:contestId" },
  { Component: screen("ProblemWorkspace"), path: "contest/:contestId/problem/:problemId?" },
  { Component: screen("RunsView"), path: "contest/:contestId/runs" },
  { Component: screen("RunDetailView"), path: "contest/:contestId/runs/:runId" },
  { Component: screen("StandingsView"), path: "contest/:contestId/standings" },
  { Component: screen("NotFoundView"), path: "*" },
];
