import { contestQueryKeys } from "@iamnalinor/better-judge/ui";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, test, vi } from "vitest";

import {
  groupQueryScope,
  refreshGroupQueries,
} from "#web/features/contests/hse-adapter/group-queries.ts";

const instance = { origin: "https://contest.solutions", entryPath: "/cgi-bin/new-client" };
const ref = { instance, contestId: "840" };
const user = { id: "fixture", login: "fixture", displayName: "Тестов А. Б." };

test("refreshes only the group readers for the opened contest or catalog", async () => {
  const client = new QueryClient();
  const scope = groupQueryScope(instance);
  const screens = {
    catalog: [...contestQueryKeys.contestScope(ref), user.id, "catalogPreview"],
    task: [...contestQueryKeys.variant(ref, user.id), user.displayName],
    availability: [...contestQueryKeys.standingsAvailability(ref, user.id), user.displayName],
    results: contestQueryKeys.standings(ref, user.id),
    status: contestQueryKeys.status(ref, user.id),
    otherAccount: contestQueryKeys.standings(ref, "other"),
    otherContest: contestQueryKeys.standings({ ...ref, contestId: "841" }, user.id),
  };
  const load = vi.fn<(screen: string) => string>((screen) => screen);
  const subscriptions = Object.entries(screens).map(([name, queryKey]) => {
    client.setQueryData(queryKey, name);
    return new QueryObserver(client, {
      queryKey,
      staleTime: Infinity,
      queryFn: () => load(name),
    }).subscribe(vi.fn());
  });

  try {
    expect(load).not.toHaveBeenCalled();
    await refreshGroupQueries(client, scope, { userId: user.id, contestId: ref.contestId });
    expect(load.mock.calls).toEqual([["task"], ["availability"], ["results"]]);
    load.mockClear();
    await refreshGroupQueries(client, scope, { userId: user.id });
    expect(load.mock.calls).toEqual([["catalog"]]);
  } finally {
    for (const unsubscribe of subscriptions) {
      unsubscribe();
    }
    client.clear();
  }
});
