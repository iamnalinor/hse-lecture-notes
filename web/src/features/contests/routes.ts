import type { RouteObject } from "react-router";

import { CONTEST_ROUTE_PATTERNS } from "@iamnalinor/better-judge/ui";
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
  { Component: screen("ProblemWorkspace"), path: CONTEST_ROUTE_PATTERNS.contest },
  { Component: screen("ProblemWorkspace"), path: CONTEST_ROUTE_PATTERNS.problem },
  { Component: screen("RunsView"), path: CONTEST_ROUTE_PATTERNS.runs },
  { Component: screen("RunDetailView"), path: CONTEST_ROUTE_PATTERNS.run },
  { Component: screen("StandingsView"), path: CONTEST_ROUTE_PATTERNS.standings },
  { Component: screen("NotFoundView"), path: "*" },
];
