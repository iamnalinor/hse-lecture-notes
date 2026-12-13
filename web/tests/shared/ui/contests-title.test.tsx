import { render } from "@testing-library/react";
import { useEffect } from "react";
import { expect, test } from "vitest";

import { useContestsTitle } from "#web/shared/ui/contests-title.ts";

function JudgeLoginTitle() {
  useEffect(() => {
    document.title = "Вход в ejudge";
  }, []);
  return null;
}

function LoginRoute() {
  useContestsTitle("/ejudge/login");
  return <JudgeLoginTitle />;
}

test("normalizes the login title when the screen writes it before observation", () => {
  render(<LoginRoute />);
  expect(document.title).toBe("Вход — Better Judge");
});
