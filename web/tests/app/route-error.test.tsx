import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, type RouteObject, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readData } from "#web/api/read-data.ts";
import { createQueryClient } from "#web/app/query-client.ts";
import { RouteError } from "#web/app/route-error.tsx";
import { appRoutes } from "#web/app/router.tsx";

vi.mock("#web/shared/layout/top-bar.tsx", () => ({
  TopBar: ({ children }: { readonly children: React.ReactNode }) => children,
}));
vi.mock("#web/shared/layout/site-footer.tsx", () => ({ SiteFooter: () => null }));
vi.mock("#web/app/lazy-chat.tsx", () => ({ LazyChat: () => null }));
const connection = vi.hoisted(() => ({ isOnline: true }));
vi.mock("#web/shared/offline/online-status.ts", () => ({
  useIsOnline: () => connection.isOnline,
}));

const show = (routes: RouteObject[], path: string, client = createQueryClient()): void => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

const throwing = (error: unknown): RouteObject[] => [
  {
    errorElement: <RouteError />,
    loader: () => {
      throw error;
    },
    path: "/",
  },
];

afterEach(() => {
  connection.isOnline = true;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RouteError", () => {
  it("says there is no such page for a missing note outside the catalog", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("courses.json")
            ? Response.json({ lectures: {}, preps: {}, programs: [] })
            : new Response("", { status: 404 }),
        ),
      ),
    );
    const client = createQueryClient();
    show(appRoutes(client), "/extra/vvpi/no_such_note", client);
    // The missing file is asked for twice, a second apart.
    expect(
      await screen.findByText("Такой страницы нет", undefined, { timeout: 5000 }),
    ).toBeVisible();
  });

  it("does not blame the connection for a failure of the page itself", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    connection.isOnline = false;
    show(throwing(new RangeError("broken table")), "/");
    expect(await screen.findByText("broken table")).toBeVisible();
    expect(screen.queryByText(/Нет интернета/u)).toBeNull();
  });

  it("does not blame the connection for a TypeError of the page itself", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    connection.isOnline = false;
    show(throwing(new TypeError("Cannot read properties of undefined (reading 'rows')")), "/");
    expect(
      await screen.findByText("Cannot read properties of undefined (reading 'rows')"),
    ).toBeVisible();
    expect(screen.queryByText(/Нет интернета/u)).toBeNull();
  });

  it.each(["AbortError", "TimeoutError"])(
    "does not mistake storage %s for a failed fetch",
    async (name) => {
      connection.isOnline = false;
      const error = new DOMException("storage interrupted", name);
      show(throwing(error), "/");
      expect(await screen.findByText(/storage interrupted/u)).toBeVisible();
    },
  );

  it("explains an offline timeout during a page request", async () => {
    connection.isOnline = false;
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")));
    show(
      [
        {
          path: "/",
          loader: async () => await readData("/data/index.json"),
          errorElement: <RouteError />,
        },
      ],
      "/",
    );
    expect(await screen.findByText(/Нет интернета/u)).toBeVisible();
  });

  it("names the thrown value when it is not an error", async () => {
    show(throwing("quota exceeded"), "/");
    expect(await screen.findByText("quota exceeded")).toBeVisible();
  });
});
