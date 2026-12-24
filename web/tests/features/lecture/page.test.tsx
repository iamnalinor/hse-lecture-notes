import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SyncedPart } from "#web/domain/synced.ts";

import {
  catalogQuery,
  docMetaQuery,
  fragmentQuery,
  labelIndexQuery,
  macrosQuery,
} from "#web/api/queries.ts";
import { Component } from "#web/features/lecture/page.tsx";

const WEEK_ID = "03_sep16_permutations_determinant";

const NEXT_ID = "04_sep23_determinant_properties";

const open = (entry: string, synced: SyncedPart[] = []) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(catalogQuery.queryKey, {
    lectures: {
      algebra: [
        {
          date: "2026-09-16",
          lecture: 3,
          synced,
          title: "Перестановки",
          weekId: WEEK_ID,
        },
        {
          date: "2026-09-23",
          lecture: 4,
          synced: [],
          title: "Определитель",
          weekId: NEXT_ID,
        },
      ],
    },
    legal: { documents: [], groups: [] },
    preps: {},
    programs: [],
  });
  client.setQueryData(docMetaQuery("algebra", WEEK_ID).queryKey, {
    date: "2026-09-16",
    dateRu: "16 сентября 2026",
    kind: "notes",
    lecture: 3,
    title: "Перестановки",
    toc: [{ id: "sec:lec03:theory", level: 1, text: "Теория" }],
  });
  client.setQueryData(
    fragmentQuery("algebra", WEEK_ID).queryKey,
    '<section id="sec:lec03:theory"><h1>Теория</h1><p>Текст лекции</p></section>',
  );
  client.setQueryData(labelIndexQuery.queryKey, {});
  client.setQueryData(macrosQuery.queryKey, {});
  const router = createMemoryRouter(
    [
      {
        Component,
        ErrorBoundary: () => <p>нет страницы</p>,
        path: ":course/:weekId",
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
};

describe("lecture page addresses", () => {
  beforeEach(() => {
    // jsdom has no media queries; the page asks one to pick its table of contents.
    vi.stubGlobal("matchMedia", () => ({
      addEventListener: () => undefined,
      matches: true,
      removeEventListener: () => undefined,
    }));
  });

  it("moves a link with an outdated slug to the lecture with the same number", async () => {
    const router = open("/algebra/03_sep16_permutations?x=1#thm:lec03:sign");
    expect(await screen.findByText("Текст лекции")).toBeInTheDocument();
    // The same title as the static copy of the page: the topic alone.
    expect(document.title).toBe("Перестановки · Конспекты ПИ ФКН");
    expect(router.state.location.pathname).toBe(`/algebra/${WEEK_ID}/`);
    expect(router.state.location.hash).toBe("#thm:lec03:sign");
    expect(router.state.location.search).toBe("?x=1");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it.each<[SyncedPart[], string]>([
    [["lecture"], "Сверено с лекцией"],
    [["lecture", "seminars"], "Сверено с лекцией и семинарами"],
  ])("says what the note %j was synced with, without a date", async (synced, text) => {
    open(`/algebra/${WEEK_ID}`, synced);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("says nothing about syncing when the note is not synced", async () => {
    open(`/algebra/${WEEK_ID}`);
    await screen.findByText("Текст лекции");
    expect(screen.queryByText(/Сверено с лекцией/)).toBeNull();
  });

  it("says the date under the title, not in the row above it", async () => {
    open(`/algebra/${WEEK_ID}`);
    await screen.findByText("Текст лекции");
    const row = screen.getByRole("navigation", { name: "Лекции курса" });
    expect(row).toHaveTextContent("Лекция 3");
    expect(row).not.toHaveTextContent("2026");
    expect(screen.getByRole("link", { name: /^Алгебра/u })).toHaveAttribute("href", "/algebra/");
    expect(screen.getByText("16 сентября 2026")).toBeInTheDocument();
    expect(screen.queryByText(/мин чтения/u)).toBeNull();
  });

  it("opens the next lecture on the right arrow", async () => {
    const router = open(`/algebra/${WEEK_ID}`);
    await screen.findByText("Текст лекции");
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    fireEvent.keyDown(document.body, { altKey: true, key: "ArrowRight" });
    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe(`/algebra/${WEEK_ID}`);
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/algebra/${NEXT_ID}/`);
    });
  });

  it("leaves the arrows to a text field", async () => {
    const router = open(`/algebra/${WEEK_ID}`);
    await screen.findByText("Текст лекции");
    const field = document.createElement("input");
    document.body.append(field);
    fireEvent.keyDown(field, { key: "ArrowRight" });
    field.remove();
    expect(router.state.location.pathname).toBe(`/algebra/${WEEK_ID}`);
  });

  it("answers 404 for a lecture number the course does not have", async () => {
    open("/algebra/07_oct14_matrix_rank");
    expect(await screen.findByText("нет страницы")).toBeInTheDocument();
  });
});
