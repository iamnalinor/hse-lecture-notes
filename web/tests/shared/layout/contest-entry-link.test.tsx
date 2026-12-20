import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import type { ConnectionInfo } from "#web/domain/connection.ts";

import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";

const monaco = vi.hoisted(() => ({ preloadMonaco: vi.fn() }));
vi.mock("@iamnalinor/better-judge/ui/monaco-preload", () => monaco);

const withConnection = (connection: ConnectionInfo | undefined, isDesktop: boolean) => {
  // jsdom has no Network Information API: define it for the test.
  Object.defineProperty(globalThis.navigator, "connection", {
    configurable: true,
    value: connection,
  });
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({ matches: isDesktop, media: query }) as MediaQueryList,
  );
};

const renderLink = () => {
  const router = createMemoryRouter(
    [{ path: "/", element: <ContestEntryLink>ejudge</ContestEntryLink> }],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return screen.getByRole("link", { name: "ejudge" });
};

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis.navigator, "connection");
  monaco.preloadMonaco.mockClear();
});

it.each([
  ["Wi-Fi on a phone", { type: "wifi" }, false],
  ["a desktop without the connection API", undefined, true],
] as const)("starts loading the editor on hover over %s", async (_, connection, isDesktop) => {
  withConnection(connection, isDesktop);
  fireEvent.pointerEnter(renderLink());
  await waitFor(() => {
    expect(monaco.preloadMonaco).toHaveBeenCalledOnce();
  });
});

it.each([
  ["cellular", { type: "cellular" }, false],
  ["data saver", { saveData: true, type: "wifi" }, true],
  ["2G", { effectiveType: "2g", type: "wifi" }, true],
  ["an unknown link on a phone", undefined, false],
] as const)(
  "waits for the section on %s: hover, focus and touch load nothing",
  async (_, connection, isDesktop) => {
    withConnection(connection, isDesktop);
    const link = renderLink();
    fireEvent.pointerEnter(link);
    fireEvent.focus(link);
    fireEvent.touchStart(link);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(monaco.preloadMonaco).not.toHaveBeenCalled();
  },
);
