import { expect, it, vi } from "vitest";

import { createListeners } from "#web/shared/listeners.ts";

it("unsubscribes one listener without affecting the others", () => {
  const listeners = createListeners();
  const first = vi.fn();
  const second = vi.fn();
  const unsubscribe = listeners.subscribe(first);
  listeners.subscribe(second);

  listeners.emit();
  unsubscribe();
  listeners.emit();

  expect(first).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledTimes(2);
});
