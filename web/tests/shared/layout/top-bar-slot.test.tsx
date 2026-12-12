import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { type TopBarSlotHandle, useTopBarSlot } from "#web/shared/layout/top-bar-slot.ts";

const Outer = () => <b>outer slot</b>;
const Inner = () => <i>inner slot</i>;

const Slot = () => {
  const Component = useTopBarSlot();
  return Component === undefined ? <p>no slot</p> : createElement(Component);
};

const renderAt = (path: string, handles: Record<string, TopBarSlotHandle | undefined>) => {
  const router = createMemoryRouter(
    [
      {
        children: [
          {
            children: [{ element: <p>leaf</p>, handle: handles["leaf"], path: "leaf" }],
            element: <Outlet />,
            handle: handles["section"],
            path: "section",
          },
          { element: <p>home</p>, index: true },
        ],
        element: (
          <>
            <Slot />
            <Outlet />
          </>
        ),
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
};

describe("useTopBarSlot", () => {
  it("is empty where no matched route has a slot", () => {
    renderAt("/", {});
    expect(screen.getByText("no slot")).toBeTruthy();
  });

  it("takes the slot of the matched route", () => {
    renderAt("/section/leaf", { section: { topBarSlot: Outer } });
    expect(screen.getByText("outer slot")).toBeTruthy();
  });

  it("prefers the deepest route with a slot", () => {
    renderAt("/section/leaf", { leaf: { topBarSlot: Inner }, section: { topBarSlot: Outer } });
    expect(screen.getByText("inner slot")).toBeTruthy();
    expect(screen.queryByText("outer slot")).toBeNull();
  });
});
