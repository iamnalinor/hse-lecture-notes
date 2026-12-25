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
    launched: (owner: null | number = null) => {
      renderHook(() => {
        useChatLaunch(owner, ({ text }) => {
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
  const visit = await loadPage();
  expect(visit.isOpen()).toBe(false);
  // And what was open before that visit does not come back with a later version.
  visit.reloadSite(() => undefined);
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

it("does not give a search query to another account", async () => {
  const page = await loadPage();
  page.askInNewChat("секрет");
  expect(page.launched(2)).toEqual([]);
  page.reloadSite(() => undefined);
  const updated = await loadPage();
  expect(updated.launched(2)).toEqual([]);
  expect(updated.launched()).toEqual(["секрет"]);
});

it("forgets the last visit's screen even when nothing of the chat is loaded", async () => {
  sessionStorage.setItem("hse_screen:chat_shown", '[["guest","old"]]');
  sessionStorage.setItem("hse_chat_drafts:guest", "{}");
  await import("#web/shared/offline/site-reload.ts");
  expect(sessionStorage.getItem("hse_screen:chat_shown")).toBeNull();
  expect(sessionStorage.getItem("hse_chat_drafts:guest")).toBe("{}");
});
