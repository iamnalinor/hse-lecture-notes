import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ChatUser } from "#web/domain/chat/model.ts";

import { useComposerDrafts } from "#web/shared/chat/session/use-composer-drafts.ts";

const account: ChatUser = { id: 1, name: "Студент" };

it("drops a pending login migration when the remounted chat opens on another page", () => {
  const first = renderHook(({ page, user }) => useComposerDrafts(page, user), {
    initialProps: { page: "/algebra/a", user: null as ChatUser | null },
  });
  act(() => {
    first.result.current.forThread(null).setDraft("Почему так?");
  });
  // The account arrives in the same update as the login.
  act(() => {
    first.result.current.forThread(null).onLogin(account);
    first.rerender({ page: "/algebra/a", user: account });
  });
  expect(first.result.current.migration).not.toBeNull();
  first.unmount();

  const second = renderHook(() => useComposerDrafts("/algebra/b", account));
  expect(second.result.current.migration).toBeNull();
});

it("keeps the pending migration when the chat remounts on the same page", () => {
  const first = renderHook(({ user }) => useComposerDrafts("/algebra/a", user), {
    initialProps: { user: null as ChatUser | null },
  });
  act(() => {
    first.result.current.forThread(null).setDraft("Почему так?");
  });
  act(() => {
    first.result.current.forThread(null).onLogin(account);
    first.rerender({ user: account });
  });
  first.unmount();

  const second = renderHook(() => useComposerDrafts("/algebra/a", account));
  expect(second.result.current.migration).not.toBeNull();
  expect(second.result.current.forThread(null).text).toBe("Почему так?");
});
