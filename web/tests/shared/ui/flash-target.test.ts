import { expect, it } from "vitest";

import { flashTarget } from "#web/shared/ui/flash-target.ts";

it("keeps the highlight until the target's own animation ends", () => {
  const target = document.createElement("div");
  const child = document.createElement("span");
  target.append(child);
  const clear = flashTarget(target, "flash", 1400);
  try {
    child.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(target).toHaveClass("flash");

    target.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(target).not.toHaveClass("flash");
  } finally {
    clear();
  }
});
