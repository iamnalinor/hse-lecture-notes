import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { createQueryClient } from "#web/app/query-client.ts";
import { appRoutes } from "#web/app/router.tsx";

vi.mock("#web/shared/layout/top-bar.tsx", () => ({ TopBar: () => null }));
vi.mock("#web/shared/layout/site-footer.tsx", () => ({ SiteFooter: () => null }));
vi.mock("#web/shared/layout/back-bar.tsx", () => ({ BackBar: () => null }));
vi.mock("#web/shared/offline/update-banner.tsx", () => ({ UpdateBanner: () => null }));
vi.mock("#web/app/lazy-chat.tsx", () => ({ LazyChat: () => null }));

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
]);

/** Serves the data files from `DATA` (404 for the rest); `failing` answers 500. */
const stubData = (failing?: string) => {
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
  const fetch = vi.fn((url: string) => Promise.resolve(respond(url)));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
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
  stubData("courses.json");
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client), { initialEntries: ["/"] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByText("Не получилось открыть страницу", {}, { timeout: 4000 }),
  ).toBeInTheDocument();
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
