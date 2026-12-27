import { onlineManager } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { fragmentQuery } from "#web/api/queries.ts";
import { createQueryClient } from "#web/app/query-client.ts";

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

it("reads a saved document while offline instead of pausing until the network is back", async () => {
  const requests: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    requests.push(url);
    return Promise.resolve(new Response("<p>Текст лекции</p>"));
  });
  onlineManager.setOnline(false);
  const client = createQueryClient();
  expect(await client.query(fragmentQuery("algebra", "01"))).toContain("Текст лекции");
  expect(await client.query(fragmentQuery("algebra", "02"))).toContain("Текст лекции");
  expect(requests).toHaveLength(2);
});
