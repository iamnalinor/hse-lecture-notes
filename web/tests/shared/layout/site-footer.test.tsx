import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SiteFooter } from "#web/shared/layout/site-footer.tsx";

vi.mock("#web/shared/offline/offline-status.tsx", () => ({ OfflineStatus: () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const builtAt = "2026-12-01T22:15:00.000Z";

it("shows the manifest time in Moscow for the loaded client", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ id: "dev", builtAt })));
  render(<SiteFooter />);
  expect(await screen.findByText(/2 декабря.*01:15/u)).toHaveAttribute("datetime", builtAt);
});

it("does not label the open page with another deployment's timestamp", async () => {
  const response = Promise.resolve(Response.json({ id: "other", builtAt }));
  vi.stubGlobal("fetch", () => response);
  render(<SiteFooter />);
  await act(async () => {
    await response;
  });
  expect(screen.queryByText(/Сборка от/u)).toBeNull();
});
