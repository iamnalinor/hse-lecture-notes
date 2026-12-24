import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
});

const loadPage = async () => {
  vi.resetModules();
  const { isAfterSiteReload, reloadSite } = await import("#web/shared/offline/site-reload.ts");
  const { askInNewChat } = await import("#web/shared/chat/launch.ts");
  const { setChatOpen, useIsChatOpen } = await import("#web/shared/chat/open-state.ts");
  const { useChatLaunch } = await import("#web/shared/chat/launch-store.ts");
  const { renderHook } = await import("@testing-library/react");
  const launched: string[] = [];
  return {
    askInNewChat,
    isAfterSiteReload,
    isOpen: () => renderHook(() => useIsChatOpen()).result.current,
    launched: () => {
      renderHook(() => {
        useChatLaunch(({ text }) => {
          launched.push(text);
        });
      });
      return launched;
    },
    reloadSite,
    setChatOpen,
  };
};

it("reopens the panel after the site loaded its new version, once", async () => {
  const old = await loadPage();
  expect(old.isAfterSiteReload).toBe(false);
  old.setChatOpen(true);
  const load = vi.fn();
  old.reloadSite(load);
  expect(load).toHaveBeenCalledOnce();

  const updated = await loadPage();
  expect(updated.isAfterSiteReload).toBe(true);
  expect(updated.isOpen()).toBe(true);
  // The browser's own reload is a new visit.
  expect((await loadPage()).isOpen()).toBe(false);
});

it("asks the search query again when the chat code came only with the new version", async () => {
  const old = await loadPage();
  old.askInNewChat("определитель");
  old.reloadSite(() => undefined);
  const updated = await loadPage();
  expect(updated.launched()).toEqual(["определитель"]);
  updated.reloadSite(() => undefined);
  expect((await loadPage()).launched()).toEqual([]);
});
