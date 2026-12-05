import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { catalogQuery } from "#web/api/queries.ts";
import { LegacyPdfRedirect } from "#web/app/legacy-redirect.tsx";

const openPdf = (entry: string) => {
  const client = new QueryClient();
  client.setQueryData(catalogQuery.queryKey, {
    lectures: {
      algebra: [
        {
          date: "2026-09-16",
          lecture: 3,
          synced: [],
          title: "Перестановки",
          weekId: "03_sep16_permutations_determinant",
        },
      ],
    },
    legal: { documents: [], groups: [] },
    preps: {},
    programs: [],
  });
  const router = createMemoryRouter(
    [
      {
        Component: LegacyPdfRedirect,
        ErrorBoundary: () => <p>нет файла</p>,
        path: "pdf/:file",
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

describe("LegacyPdfRedirect", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends an old lecture PDF link to the file of the lecture with the same number", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { hash: "#page=3", replace });
    openPdf("/pdf/algebra_03_sep16_permutations.pdf");
    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(
        "/pdf/algebra_03_sep16_permutations_determinant.pdf#page=3",
      );
    });
  });

  it("answers 404 when the file is missing under its current name or matches no lecture", async () => {
    openPdf("/pdf/algebra_03_sep16_permutations_determinant.pdf");
    expect(await screen.findByText("нет файла")).toBeInTheDocument();
  });

  it("answers 404 for PDFs that are not lectures", async () => {
    openPdf("/pdf/algebra_theory.pdf");
    expect(await screen.findByText("нет файла")).toBeInTheDocument();
  });
});
