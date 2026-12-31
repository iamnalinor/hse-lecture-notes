import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { pageSeoQuery } from "#web/api/queries.ts";
import { AppShell } from "#web/app/app-shell.tsx";

vi.mock("#web/shared/layout/top-bar.tsx", () => ({ TopBar: () => null }));
vi.mock("#web/shared/layout/site-footer.tsx", () => ({ SiteFooter: () => null }));
vi.mock("#web/shared/layout/back-bar.tsx", () => ({ BackBar: () => null }));
vi.mock("#web/shared/offline/update-banner.tsx", () => ({ UpdateBanner: () => null }));
vi.mock("#web/app/lazy-chat.tsx", () => ({ LazyChat: () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
});

it("starts the page with a hidden link to its Markdown, which follows the navigation", async () => {
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <h1>home</h1> },
          { path: "/legal/:docId/", element: <h1>document</h1> },
          { path: "/grades/", element: <h1>grades</h1> },
        ],
      },
    ],
    { initialEntries: ["/legal/popatkus/"] },
  );
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const hint = () => view.container.querySelector("main")?.firstElementChild;
  expect(hint()).toHaveClass("sr-only");
  expect(hint()).toHaveTextContent(
    /^ИИ-агентам лучше читать.* в Markdown.*: \/legal\/popatkus\.md$/u,
  );
  const link = view.getByRole("link", {
    name: /Эта страница: \/legal\/popatkus\.md$/u,
  });
  expect(link).toHaveAttribute("href", "/legal/popatkus.md");
  expect(link).toHaveAttribute("tabindex", "-1");

  await act(() => router.navigate("/grades/"));
  expect(hint()).toHaveTextContent(/^Как получить оценки студента через API.*: \/grades\.md$/u);
  await act(() => router.navigate("/"));
  expect(hint()).toHaveTextContent(/^На сайте есть конспекты.*: \/index\.md.*: \/grades\.md$/u);
});

it("does not fade in the entry page, which is already on screen, but fades in the next one", async () => {
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <p>home</p> },
          { path: "/algebra", element: <p>course</p> },
        ],
      },
    ],
    { initialEntries: ["/"] },
  );
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(view.container.querySelector("[data-page]")).toHaveAttribute("data-page", "entry");
  await act(() => router.navigate("/algebra"));
  expect(view.container.querySelector("[data-page]")).toHaveAttribute("data-page", "");
  await act(() => router.navigate("/"));
  expect(view.container.querySelector("[data-page]")).toHaveAttribute("data-page", "");
});

it("fades between the list of calculators and a course, but keeps the page when the course changes", async () => {
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [
          { path: "/grades/calculator/", element: <p>courses</p> },
          { path: "/grades/calculator/:pudId/", element: <p>calculator</p> },
        ],
      },
    ],
    { initialEntries: ["/grades/calculator/"] },
  );
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const shown = () => view.container.querySelector("[data-page]");
  const list = shown();
  await act(() => router.navigate("/grades/calculator/algebra/"));
  const calculator = shown();
  expect(calculator).not.toBe(list);
  expect(calculator).toHaveAttribute("data-page", "");
  await act(() => router.navigate("/grades/calculator/calculus/"));
  expect(shown()).toBe(calculator);
  await act(() => router.navigate("/grades/calculator/"));
  expect(shown()).not.toBe(calculator);
});

it("keeps the calculator while the next course loads on a site under a path prefix", async () => {
  vi.stubEnv("BASE_URL", "/pr-1/");
  const course = Promise.withResolvers<null>();
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [
          {
            path: "/grades/calculator/:pudId/",
            element: <p>calculator</p>,
            loader: async ({ params }) =>
              params["pudId"] === "calculus" ? await course.promise : null,
          },
        ],
      },
    ],
    {
      basename: "/pr-1/",
      hydrationData: { loaderData: { "0-0": null } },
      initialEntries: ["/pr-1/grades/calculator/algebra/"],
    },
  );
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const calculator = view.container.querySelector("[data-page]");
  expect(calculator).not.toBeNull();
  let navigation: Promise<void> | undefined;
  act(() => {
    navigation = router.navigate("/grades/calculator/calculus/");
  });
  expect(router.state.navigation.state).toBe("loading");
  expect(view.container.querySelector("[data-page]")).toBe(calculator);
  await act(async () => {
    course.resolve(null);
    await navigation;
  });
  expect(router.state.navigation.state).toBe("idle");
  expect(router.state.location.pathname).toBe("/pr-1/grades/calculator/calculus/");
  expect(view.container.querySelector("[data-page]")).toBe(calculator);
});

const readSearchMetadata = () => [
  document.head.querySelector('meta[name="article:published_time"]')?.getAttribute("content"),
  document.head.querySelector('meta[property="article:published_time"]')?.getAttribute("content"),
  document.head.querySelector('meta[property="article:modified_time"]')?.getAttribute("content"),
  document.head.querySelector('meta[name="keywords"]')?.getAttribute("content"),
];

it("updates the publication tags and keywords on navigation and removes absent values", async () => {
  const client = new QueryClient();
  client.setQueryData(pageSeoQuery.queryKey, {
    "": { created: "2026-09-01", keywords: ["конспекты", "ВШЭ"], modified: "2026-09-10" },
    "algebra/theory": {
      created: "2026-09-03",
      keywords: ["теория алгебры"],
      modified: "2026-09-08",
    },
    "legal/academic_leave": { keywords: ["академический отпуск"] },
  });
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [{ path: "*", element: <p>page</p> }],
      },
    ],
    { initialEntries: ["/"] },
  );
  try {
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(readSearchMetadata()).toEqual([
      "2026-09-01",
      "2026-09-01",
      "2026-09-10",
      "конспекты, ВШЭ",
    ]);
    await act(() => router.navigate("/algebra/theory/"));
    expect(readSearchMetadata()).toEqual([
      "2026-09-03",
      "2026-09-03",
      "2026-09-08",
      "теория алгебры",
    ]);
    await act(() => router.navigate("/legal/academic_leave/"));
    expect(readSearchMetadata()).toEqual([undefined, undefined, undefined, "академический отпуск"]);
    await act(() => router.navigate("/without-metadata/"));
    expect(readSearchMetadata()).toEqual([undefined, undefined, undefined, undefined]);
  } finally {
    document.head
      .querySelectorAll(
        'meta[name="keywords"], meta[name="article:published_time"], meta[property="article:published_time"], meta[property="article:modified_time"]',
      )
      .forEach((tag) => {
        tag.remove();
      });
  }
});
