import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ChatStepsBlock } from "#web/shared/chat/messages/steps.tsx";

import { renderWithApp } from "../../../support/render.tsx";

it("keeps collapsed results out of the tab order and restores focus on collapse", async () => {
  const user = userEvent.setup();
  renderWithApp(
    <>
      <ChatStepsBlock
        isBackgroundResponse={false}
        isCheckingBrowser={false}
        isRunningSteps={false}
        onJumpToBlock={vi.fn()}
        steps={[{ kind: "search", state: "done", res: ["Матрицы"], links: ["/algebra/01/"] }]}
      />
      <button type="button">Next</button>
    </>,
  );
  const toggle = screen.getByRole("button", { expanded: false });
  toggle.focus();
  await user.tab();
  expect(screen.getByText("Next")).toHaveFocus();
  await user.click(toggle);
  await user.tab();
  expect(screen.getByRole("link")).toHaveFocus();
  fireEvent.click(toggle);
  expect(toggle).toHaveFocus();
});
