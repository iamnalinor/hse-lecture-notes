import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";

import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";

const monaco = vi.hoisted(() => ({ preloadMonaco: vi.fn() }));
vi.mock("@iamnalinor/better-judge/ui/monaco-preload", () => monaco);

it("loads nothing of Better Judge on hover, focus or touch", async () => {
  const router = createMemoryRouter(
    [{ path: "/", element: <ContestEntryLink>ejudge</ContestEntryLink> }],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  const link = screen.getByRole("link", { name: "ejudge" });
  fireEvent.pointerEnter(link);
  fireEvent.focus(link);
  fireEvent.touchStart(link);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(monaco.preloadMonaco).not.toHaveBeenCalled();
});
