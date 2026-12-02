import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { resolveQuestionLimit } from "#web/domain/chat/model.ts";
import { useChatAuthState } from "#web/shared/chat/session/use-state.ts";

it("uses the configured question limit before any allowance has been issued", () => {
  const { result } = renderHook(useChatAuthState);

  expect(result.current.maxQuestionChars).toBe(resolveQuestionLimit());
});
