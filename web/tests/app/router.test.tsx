import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import type * as SwRegistration from "#web/shared/offline/sw-registration.ts";

import { catalogQuery, pageSeoQuery } from "#web/api/queries.ts";
import { createQueryClient } from "#web/app/query-client.ts";
import { RouteError } from "#web/app/route-error.tsx";
import { appRoutes } from "#web/app/router.tsx";

vi.mock("#web/shared/layout/top-bar.tsx", () => ({
  TopBar: ({ children }: { readonly children: React.ReactNode }) => children,
}));
vi.mock("#web/shared/layout/site-footer.tsx", () => ({ SiteFooter: () => null }));
vi.mock("#web/shared/layout/back-bar.tsx", () => ({ BackBar: () => null }));

vi.mock("#web/app/lazy-chat.tsx", () => ({ LazyChat: () => null }));
const update = vi.hoisted(() => ({ isReady: false }));
vi.mock("#web/shared/offline/sw-registration.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof SwRegistration>()),
  useHasUpdate: () => update.isReady,
}));

/** Data files by name; the study plan (`curriculum.json`) is optional and missing here. */
const DATA = new Map<string, unknown>([
  [
    "courses.json",
    {
      legal: {
        documents: [
          {
            group: "study",
            short_title: "Академический отпуск",
            slug: "academic_leave",
            title: "Академический отпуск",
            url: "https://www.hse.ru/docs/1",
          },
        ],
      },
      lectures: {
        algebra: [
          { date: "2026-09-03", lecture: 1, title: "Матрицы", week_id: "01_sep03_matrices" },
        ],
      },
      preps: { algebra: [{ id: "quiz_o_symbols", title: "О-символика" }] },
      programs: [],
    },
  ],
  ["katex-macros.json", {}],
  ["index.json", {}],
  ["meta.json", { date_ru: "3 сентября", kind: "notes", lecture: 1, title: "Матрицы", toc: [] }],
  ["fragment.html", "<p>Текст лекции про матрицы.</p>"],
  ["algebra/quiz_o_symbols/fragment.html", "<p>Задачи квиза по О-символике.</p>"],
  ["legal/academic_leave/fragment.html", "<p>Как оформить академический отпуск.</p>"],
  [
    "vvpi/04_dec16_seminar/meta.json",
    {
      course_name: "Введение в программную инженерию",
      date_ru: "16 декабря 2026",
      kind: "extra",
      lecture: 4,
      title: "Семь красных линий",
      toc: [],
    },
  ],
  ["vvpi/04_dec16_seminar/fragment.html", "<p>Линия не обязана быть прямой.</p>"],
]);

/** Serves the data files from `DATA` (404 for the rest); `failing` answers 500. */
const stubData = (failing?: string, curriculum?: Promise<Response>) => {
  const respond = (url: string): Response => {
    const parts = url.split("/");
    const name = parts.at(-1) ?? "";
    const data = DATA.get(parts.slice(-3).join("/")) ?? DATA.get(name);
    if (name === failing) {
      return new Response("", { status: 500 });
    }
    if (data === undefined) {
      return new Response("", { status: 404 });
    }
    return typeof data === "string" ? new Response(data) : Response.json(data);
  };
  const fetch = vi.fn((url: string) =>
    curriculum !== undefined && url.endsWith("curriculum.json")
      ? curriculum
      : Promise.resolve(respond(url)),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  update.isReady = false;
});

it("keeps the page and its static metadata when the SEO index fails to load", async () => {
  stubData("page-seo.json");
  document.head.innerHTML =
    '<link rel="canonical" href="https://hse.nalinor.dev/" /><meta name="keywords" content="конспекты" />';
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), { initialEntries: ["/"] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(client.getQueryState(pageSeoQuery.queryKey)?.status).toBe("error");
  });
  expect(await screen.findByRole("heading", { name: "Курсы" })).toBeInTheDocument();
  expect(document.head.querySelector('meta[name="keywords"]')).toHaveAttribute(
    "content",
    "конспекты",
  );
});

it("clears the previous page head on a missing route and restores it when returning", async () => {
  stubData();
  document.head.innerHTML =
    '<link rel="canonical" href="https://hse.nalinor.dev/" /><meta property="og:url" content="https://hse.nalinor.dev/" />';
  const client = createQueryClient();
  client.setQueryData(pageSeoQuery.queryKey, { "": { keywords: ["конспекты"] } });
  const router = createMemoryRouter(appRoutes(client), { initialEntries: ["/"] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Курсы" });
  await act(() => router.navigate("/algebra/quiz-unknown/"));
  expect(await screen.findByText("Такой страницы нет")).toBeInTheDocument();
  expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
  expect(document.head.querySelector('meta[property="og:url"]')).toBeNull();
  expect(document.head.querySelector('meta[name="keywords"]')).toBeNull();
  expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("heading", { name: "Курсы" })).toBeInTheDocument();
  expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://hse.nalinor.dev/",
  );
  expect(document.head.querySelector('meta[property="og:url"]')).toHaveAttribute(
    "content",
    "https://hse.nalinor.dev/",
  );
  expect(document.head.querySelector('meta[name="keywords"]')).toHaveAttribute(
    "content",
    "конспекты",
  );
});

it.each([
  [
    "/algebra/quiz-o-symbols/?x=1#sec:quiz-o-symbols:tasks",
    "/algebra/quiz_o_symbols/?x=1#sec:quiz_o_symbols:tasks",
    "Задачи квиза по О-символике.",
  ],
  [
    "/algebra/01-sep03-matrices/?x=1#sec:lec01:matrix-product",
    "/algebra/01_sep03_matrices/?x=1#sec:lec01:matrix-product",
    "Текст лекции про матрицы.",
  ],
  ["/algebra/quiz-unknown/", "/algebra/quiz-unknown/", "Такой страницы нет"],
])("resolves %s to %s only when the document exists", async (entry, expected, content) => {
  stubData();
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), { initialEntries: [entry] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText(content);
  const { pathname, search, hash } = router.state.location;
  expect(`${pathname}${search}${hash}`).toBe(expected);
  expect(router.state.historyAction).toBe(entry === expected ? "POP" : "REPLACE");
});

it("redirects a legal document alias without fetching data under the alias", async () => {
  const fetch = stubData();
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), {
    initialEntries: ["/legal/academic-leave/"],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("Как оформить академический отпуск.");
  expect(router.state.location.pathname).toBe("/legal/academic_leave/");
  const requests = fetch.mock.calls.map(([url]) => url);
  expect(requests).toContainEqual(expect.stringContaining("/legal/academic_leave/meta.json"));
  expect(requests.some((url) => url.includes("/legal/academic-leave/"))).toBe(false);
});

/* React 19 keeps a displayed Suspense fallback on screen for at least 300 ms. */
it("opens the home page without a Suspense fallback: the shared data is loaded before the first render", async () => {
  stubData();
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), { initialEntries: ["/"] });
  const skeletonsInContent: number[] = [];
  const observer = new MutationObserver(() => {
    skeletonsInContent.push(document.querySelectorAll("#content [aria-busy='true']").length);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(
    await screen.findByRole("heading", { name: "Курсы" }, { timeout: 4000 }),
  ).toBeInTheDocument();
  observer.disconnect();
  expect(skeletonsInContent.every((count) => count === 0)).toBe(true);
});

it("shows the error page when the catalog cannot be loaded", async () => {
  const curriculum = Promise.withResolvers<Response>();
  stubData("courses.json", curriculum.promise);
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), { initialEntries: ["/"] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // The route is still loading when the skeleton observes the failed catalog query.
  await waitFor(
    () => {
      expect(client.getQueryState(catalogQuery.queryKey)?.status).toBe("error");
    },
    { timeout: 4000 },
  );
  expect(screen.getByRole("status", { name: "Загрузка" })).toBeInTheDocument();
  curriculum.resolve(new Response("", { status: 404 }));
  expect(
    await screen.findByText("Не получилось открыть страницу", {}, { timeout: 4000 }),
  ).toBeInTheDocument();
});

const renderFailedRoute = (message: string) => {
  stubData();
  const router = createMemoryRouter(
    [{ ErrorBoundary: RouteError, lazy: () => Promise.reject(new TypeError(message)), path: "/" }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

const setOnline = (isOnline: boolean) => {
  vi.spyOn(globalThis.navigator, "onLine", "get").mockReturnValue(isOnline);
};

it.each([
  [
    "Failed to fetch dynamically imported module: /assets/page.js",
    "Не удалось загрузить код страницы.",
  ],
  [
    "error loading dynamically imported module: http://localhost/assets/page.js",
    "Не удалось загрузить код страницы.",
  ],
  ["Cannot load script due to integrity mismatch", "Не удалось загрузить код страницы."],
  ["Unable to preload CSS for /assets/contests.css", "Не удалось загрузить стили страницы."],
])("names what failed to load on the page itself: %s", async (message, reason) => {
  renderFailedRoute(message);
  expect(
    await screen.findByRole("heading", { name: "Не получилось открыть страницу" }),
  ).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeInTheDocument();
  // The browser's own message stays under the plain reason: it names the file.
  expect(screen.getByText(message)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /На главную/u })).toBeInTheDocument();
});

it.each([
  [false, "Страница не загрузилась. Возможно, сайт обновился или прервалась связь"],
  [true, "Сайт обновился, а эта вкладка открыта на старой версии"],
])("offers one refresh without diagnostics (update ready: %s)", async (isReady, banner) => {
  update.isReady = isReady;
  renderFailedRoute("Failed to fetch dynamically imported module: /assets/page.js");
  expect(await screen.findByText(banner)).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Обновить" }).querySelector("svg")).not.toBeNull();
  expect(screen.queryByText("Диагностика")).toBeNull();
});

it("explains offline reading and switches back when the connection returns", async () => {
  setOnline(false);
  renderFailedRoute("Failed to fetch dynamically imported module: /assets/page.js");
  expect(
    await screen.findByText("Нет интернета. Открытые раньше конспекты доступны и без него"),
  ).toBeInTheDocument();
  expect(screen.getByText(/эта страница еще не сохранена офлайн/u)).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Обновить" })).toHaveLength(1);

  setOnline(true);
  act(() => {
    globalThis.dispatchEvent(new Event("online"));
  });
  expect(
    await screen.findByText(
      "Страница не загрузилась. Возможно, сайт обновился или прервалась связь",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Не удалось загрузить код страницы.")).toBeInTheDocument();
});

/* A Suspense fallback shown after the router is idle makes React Router restore the scroll position of a reload
on the short skeleton: the position is clamped and lost once the text arrives. */
it("opens a lecture with its text in the first render: the page data is loaded by the route", async () => {
  stubData();
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), {
    initialEntries: ["/algebra/01_sep03_matrices"],
  });
  const skeletonsInContent: number[] = [];
  const observer = new MutationObserver(() => {
    skeletonsInContent.push(document.querySelectorAll("#content [aria-busy='true']").length);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("Текст лекции про матрицы.")).toBeInTheDocument();
  observer.disconnect();
  expect(skeletonsInContent.every((count) => count === 0)).toBe(true);
});

it("opens a note outside the course catalog by its direct link", async () => {
  const fetch = stubData();
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), {
    initialEntries: ["/extra/vvpi/04_dec16_seminar/"],
  });

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("Линия не обязана быть прямой.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Семь красных линий" })).toBeInTheDocument();
  expect(fetch.mock.calls.map(([url]) => url)).toContainEqual(
    expect.stringContaining("/extra/vvpi/04_dec16_seminar/meta.json"),
  );
});
