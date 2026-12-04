import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import { catalogQuery, labelIndexQuery } from "#web/api/queries.ts";
import { Component } from "#web/features/home/page.tsx";

it("opens the home page from the small catalog without requesting the label index", () => {
  const client = new QueryClient();
  client.setQueryData(catalogQuery.queryKey, {
    lectures: {},
    legal: { documents: [], groups: [] },
    preps: {},
    programs: [],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Suspense fallback="Загрузка">
          <Component />
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: /Конспекты лекций/u })).toBeVisible();
  expect(screen.queryByRole("link", { name: /Правовые документы/u })).not.toBeInTheDocument();
  expect(client.getQueryState(labelIndexQuery.queryKey)).toBeUndefined();
});

it("links to the legal documents section when legal documents are in the catalog", () => {
  const client = new QueryClient();
  client.setQueryData(catalogQuery.queryKey, {
    lectures: {},
    legal: {
      documents: [
        {
          aliases: ["ПОПАТКУС"],
          externalAppendices: [],
          group: "study",
          officialTitle: "Положение",
          scopeNote: "",
          shortTitle: "ПОПАТКУС",
          slug: "popatkus",
          status: "active",
          summary: "Экзамены и пересдачи",
          url: "https://www.hse.ru/docs/1",
        },
      ],
      groups: [{ id: "study", title: "Учеба" }],
    },
    preps: {},
    programs: [],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Suspense fallback="Загрузка">
          <Component />
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole("link", { name: /Правовые документы/u })).toHaveAttribute(
    "href",
    "/legal/",
  );
});
