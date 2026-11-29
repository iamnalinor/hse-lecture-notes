import type { QueryClient } from "@tanstack/react-query";

import { createBrowserRouter, type RouteObject } from "react-router";

import { catalogQuery, macrosQuery } from "#web/api/queries.ts";
import { PREP_IDS } from "#web/domain/preps.ts";

import { AppShell, ShellFallback } from "./app-shell.tsx";
import {
  LegacyGlossaryRedirect,
  LegacyPdfRedirect,
  LegacyTheoryRedirect,
} from "./legacy-redirect.tsx";
import { RouteError } from "./route-error.tsx";

type Page = () => Promise<{ readonly Component: React.ComponentType }>;

const PAGES = {
  course: async () => await import("#web/features/course/page.tsx"),
  home: async () => await import("#web/features/home/page.tsx"),
  lecture: async () => await import("#web/features/lecture/page.tsx"),
  prep: async () => await import("#web/features/prep/page.tsx"),
  program: async () => await import("#web/features/program/page.tsx"),
  theory: async () => await import("#web/features/theory/page.tsx"),
} satisfies Record<string, Page>;

const page = (path: string, load: Page): RouteObject => ({ lazy: async () => await load(), path });

/** Prefetch the catalog and KaTeX macros before rendering to avoid React 19's minimum
Suspense fallback duration of 300 ms. The router shows its own skeleton while prefetching. */
const loadSharedData = async (queryClient: QueryClient): Promise<null> => {
  const macros = async (): Promise<void> => {
    try {
      await queryClient.query(macrosQuery);
    } catch {
      // Not fatal here: a page without formulas opens; one with formulas reports the failure itself.
    }
  };
  await Promise.all([queryClient.query(catalogQuery), macros()]);
  return null;
};

export const appRoutes = (queryClient: QueryClient): RouteObject[] => [
  {
    loader: async () => await loadSharedData(queryClient),
    children: [
      { index: true, lazy: async () => await PAGES.home() },
      page(":course", PAGES.course),
      page(":course/theory", PAGES.theory),
      page(":course/program", PAGES.program),
      { Component: LegacyTheoryRedirect, path: ":course/registry" },
      { Component: LegacyPdfRedirect, path: "pdf/:file" },
      { Component: LegacyGlossaryRedirect, path: ":course/glossary" },
      ...PREP_IDS.map((id) => page(`:course/${id}`, PAGES.prep)),
      page(":course/:weekId", PAGES.lecture),
    ],
    Component: AppShell,
    ErrorBoundary: RouteError,
    HydrateFallback: ShellFallback,
  },
];

export const createAppRouter = (queryClient: QueryClient) =>
  createBrowserRouter(appRoutes(queryClient), { basename: import.meta.env.BASE_URL });
