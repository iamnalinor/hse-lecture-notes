import type { QueryClient } from "@tanstack/react-query";

import { lazy } from "react";
import {
  createBrowserRouter,
  type LoaderFunctionArgs,
  Navigate,
  type RouteObject,
  useLocation,
} from "react-router";

import type { Catalog } from "#web/domain/schemas.ts";

import { DataHttpError } from "#web/api/data-client.ts";
import {
  catalogQuery,
  curriculumQuery,
  docMetaQuery,
  fragmentQuery,
  labelIndexQuery,
  macrosQuery,
  pudIndexQuery,
  pudPageQuery,
  ticketBankQuery,
  useCatalog,
} from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { type CourseId, findCourse } from "#web/domain/courses.ts";
import { resolveLecture } from "#web/domain/lectures.ts";
import { findLegalDoc, LEGAL_SCOPE } from "#web/domain/legal.ts";
import { CONTESTS_SEGMENT, EXTRA_SCOPE, isContestsPath, paths } from "#web/domain/paths.ts";
import { PREP_IDS } from "#web/domain/preps.ts";
import { contestScreens, preloadContestScreens } from "#web/features/contests/routes.ts";
import { sitePathname } from "#web/shared/site-pathname.ts";

import { AppShell, ShellFallback, SiteLayout } from "./app-shell.tsx";
import { LegacyPdfRedirect, LegacyProgramRedirect } from "./legacy-redirect.tsx";
import { RouteError } from "./route-error.tsx";

type Page = () => Promise<{ readonly Component: React.ComponentType }>;

const PAGES = {
  calculator: async () => await import("#web/features/grades/calculator-page.tsx"),
  calculatorCourses: async () => await import("#web/features/grades/calculator-courses-page.tsx"),
  course: async () => await import("#web/features/course/page.tsx"),
  extra: async () => await import("#web/features/extra/page.tsx"),
  grades: async () => await import("#web/features/grades/page.tsx"),
  home: async () => await import("#web/features/home/page.tsx"),
  lecture: async () => await import("#web/features/lecture/page.tsx"),
  legal: async () => await import("#web/features/legal/page.tsx"),
  legalDoc: async () => await import("#web/features/legal/doc-page.tsx"),
  prep: async () => await import("#web/features/prep/page.tsx"),
  pud: async () => await import("#web/features/pud/page.tsx"),
  pudList: async () => await import("#web/features/pud/list-page.tsx"),
  theory: async () => await import("#web/features/theory/page.tsx"),
} satisfies Record<string, Page>;

type PageData = (args: LoaderFunctionArgs) => Promise<null>;

const page = (path: string, load: Page, data?: PageData): RouteObject => ({
  lazy: async () => await load(),
  ...(data !== undefined && { loader: data }),
  path,
});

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

/** Resolves when every fetch has settled, failed or not: a failed file is fetched again by the page, which shows
the error itself. */
const settle = async (...fetches: readonly Promise<unknown>[]): Promise<null> => {
  await Promise.allSettled(fetches);
  return null;
};

const courseId = (params: LoaderFunctionArgs["params"]) => findCourse(params["course"])?.id;

const documentPath = (catalog: Catalog, scope: string, id: string): string | undefined => {
  if (scope === LEGAL_SCOPE) {
    return findLegalDoc(catalog.legal, id) === undefined ? undefined : paths.legalDoc(id);
  }
  const course = findCourse(scope)?.id;
  if (course === undefined) {
    return undefined;
  }
  if (catalog.preps[course]?.some((prep) => prep.id === id) === true) {
    return paths.prep(course, id);
  }
  return catalog.lectures[course]?.some((lecture) => lecture.weekId === id) === true
    ? paths.lecture(course, id)
    : undefined;
};

/** Normalize the document slug after React Router has stripped the deployment basename. */
const DocumentRoutes = () => {
  const { hash, pathname, search } = useLocation();
  const catalog = useCatalog();
  const match = /^\/([a-z]+)\/([a-z0-9_]*-[a-z0-9_-]+)\/?$/u.exec(pathname);
  const scope = match?.[1];
  const slug = match?.[2];
  if (scope === undefined || slug === undefined) {
    return <AppShell />;
  }

  const id = slug.replaceAll("-", "_");
  const target = documentPath(catalog, scope, id);
  return target === undefined ? (
    <AppShell />
  ) : (
    <Navigate replace to={{ hash: hash.replaceAll(slug, () => id), pathname: target, search }} />
  );
};

/**
The page's own data, fetched before its first render, like the shared data. A page that suspends after the router
is idle shows the skeleton: React Router restores the scroll position of a reload on that short skeleton, the
position is clamped and lost, and the text jumps once it arrives.
*/
const pageData = (queryClient: QueryClient) => {
  const doc = async (course: string, docId: string) =>
    await settle(
      queryClient.query(docMetaQuery(course, docId)),
      queryClient.query(fragmentQuery(course, docId)),
      queryClient.query(labelIndexQuery),
    );

  /** The bank of a prep page; the prerendered page has a skeleton in its place (`generator.tsx`). */
  const bank = async (course: CourseId, docId: string): Promise<void> => {
    const [catalog] = await Promise.allSettled([queryClient.query(catalogQuery)]);
    const preps = catalog.status === "fulfilled" ? catalog.value.preps[course] : undefined;
    if (!import.meta.env.SSR && preps?.find((prep) => prep.id === docId)?.bank === true) {
      await queryClient.query(ticketBankQuery(course, docId));
    }
  };

  return {
    /** The study plan knows the dates of the modules the lectures are grouped by. */
    course: async () =>
      await settle(queryClient.query(labelIndexQuery), queryClient.query(curriculumQuery)),
    /** Course-wide documents: `theory` and the preps, named by the last path segment. */
    courseDoc: async ({ params, request }: LoaderFunctionArgs) => {
      const course = courseId(params);
      const docId = new URL(request.url).pathname.split("/").findLast((part) => part !== "");
      return course === undefined || docId === undefined
        ? null
        : await settle(doc(course, docId), bank(course, docId));
    },
    extra: async ({ params }: LoaderFunctionArgs) => {
      const { course, docId } = params;
      if (course === undefined || docId === undefined) {
        return null;
      }
      const scope = `${EXTRA_SCOPE}/${course}`;
      await doc(scope, docId);
      // No catalog lists these notes: the missing file is what says that there is no such page.
      const error = queryClient.getQueryState(docMetaQuery(scope, docId).queryKey)?.error;
      return error instanceof DataHttpError && error.status === 404 ? notFound() : null;
    },
    home: async () => {
      // The study plan is optional and its section already owns the query. A delayed
      // response must not hold the user on a contest URL after they click the site mark.
      const current = import.meta.env.SSR ? "" : sitePathname(location.pathname);
      return isContestsPath(current)
        ? null
        : await settle(queryClient.query(curriculumQuery), queryClient.query(pudIndexQuery));
    },
    pudList: async () =>
      await settle(queryClient.query(pudIndexQuery), queryClient.query(curriculumQuery)),
    pud: async ({ params }: LoaderFunctionArgs) => {
      const id = params["pudId"];
      return id === undefined
        ? null
        : await settle(
            queryClient.query(pudIndexQuery),
            queryClient.query(pudPageQuery(id)),
            // The dates of the modules choose the semester to open.
            queryClient.query(curriculumQuery),
          );
    },
    legalDoc: async ({ params }: LoaderFunctionArgs) => {
      const slug = params["docId"];
      // Dashed aliases render the redirect first; only the canonical route loads the document.
      return slug === undefined || slug.includes("-")
        ? null
        : await settle(
            queryClient.query(docMetaQuery(LEGAL_SCOPE, slug)),
            queryClient.query(fragmentQuery(LEGAL_SCOPE, slug)),
          );
    },
    lecture: async ({ params }: LoaderFunctionArgs) => {
      const course = courseId(params);
      if (course === undefined) {
        return null;
      }
      const [catalog] = await Promise.allSettled([queryClient.query(catalogQuery)]);
      const lectures = catalog.status === "fulfilled" ? catalog.value.lectures[course] : undefined;
      const resolved = resolveLecture(lectures ?? [], params["weekId"] ?? "");
      // An outdated slug redirects to the lecture first: its data is fetched on that route.
      return resolved?.exact === true ? await doc(course, resolved.entry.weekId) : null;
    },
  };
};

// Commit the URL immediately so Back can interrupt even a cold first visit.
const ContestLayout = lazy(async () => {
  const [{ Component }] = await Promise.all([
    import("#web/features/contests/layout.tsx"),
    preloadContestScreens(),
  ]);
  return { default: Component };
});

const contestsRoute = (): RouteObject => ({
  children: contestScreens(),
  Component: ContestLayout,
  path: CONTESTS_SEGMENT,
});

export const appRoutes = (queryClient: QueryClient): RouteObject[] => {
  const data = pageData(queryClient);
  return [
    {
      Component: SiteLayout,
      children: [
        {
          loader: async () => await loadSharedData(queryClient),
          children: [
            { index: true, lazy: async () => await PAGES.home(), loader: data.home },
            contestsRoute(),
            page("legal", PAGES.legal),
            page("programs", PAGES.pudList, data.pudList),
            page("programs/:pudId", PAGES.pud, data.pud),
            page("grades", PAGES.grades),
            page("grades/calculator", PAGES.calculatorCourses, data.pudList),
            page("grades/calculator/:pudId", PAGES.calculator, data.pud),
            page("legal/:docId", PAGES.legalDoc, data.legalDoc),
            page(`${EXTRA_SCOPE}/:course/:docId`, PAGES.extra, data.extra),
            page(":course", PAGES.course, data.course),
            page(":course/theory", PAGES.theory, data.courseDoc),
            { Component: LegacyProgramRedirect, path: ":course/program" },
            { Component: LegacyPdfRedirect, path: "pdf/:file" },
            ...PREP_IDS.map((id) => page(`:course/${id}`, PAGES.prep, data.courseDoc)),
            page(":course/:weekId", PAGES.lecture, data.lecture),
            { path: "*", loader: notFound },
          ],
          Component: DocumentRoutes,
          ErrorBoundary: RouteError,
          HydrateFallback: ShellFallback,
        },
      ],
    },
  ];
};

export const createAppRouter = (queryClient: QueryClient) =>
  createBrowserRouter(appRoutes(queryClient), { basename: import.meta.env.BASE_URL });
