import { createContestRoutes } from "@iamnalinor/better-judge/ui/react-router";
import { describe, expect, it } from "vitest";

import { contestScreens } from "#web/features/contests/routes.ts";

describe("contestScreens", () => {
  it("declares the screens Better Judge's own route factory declares", () => {
    const [upstream] = createContestRoutes({ basePath: "/ejudge" });
    const own = contestScreens();
    expect(upstream?.children?.map(({ index, path }) => [index, path])).toEqual(
      own.map(({ index, path }) => [index, path]),
    );
  });

  it("loads each screen lazily and never as children of a lazy route", async () => {
    for (const route of contestScreens()) {
      expect(route.children).toBeUndefined();
      const loaded: unknown = typeof route.lazy === "function" ? await route.lazy() : undefined;
      const hasComponent =
        typeof loaded === "object" &&
        loaded !== null &&
        "Component" in loaded &&
        typeof loaded.Component === "function";
      expect(hasComponent).toBe(true);
    }
  });
});
