import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { BackButton } from "#web/shared/ui/back-button.tsx";

const open = () => {
  const router = createBrowserRouter([{ element: <BackButton parentTo="/algebra/" />, path: "*" }]);
  render(<RouterProvider router={router} />);
  return router;
};

describe("BackButton", () => {
  afterEach(() => {
    globalThis.history.replaceState(null, "", "/");
  });

  it("opens the parent for a reader who came by a direct link", async () => {
    globalThis.history.replaceState(null, "", "/algebra/01/");
    const router = open();
    fireEvent.click(screen.getByRole("link", { name: "Назад" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/algebra/");
    });
    router.dispose();
  });

  it("returns to the page the reader came from", async () => {
    globalThis.history.replaceState(null, "", "/calculus/02/");
    const router = open();
    await router.navigate("/algebra/01/");
    fireEvent.click(screen.getByRole("link", { name: "Назад" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/calculus/02/");
    });
    router.dispose();
  });
});
