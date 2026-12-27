import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { ChatStepsBlock } from "#web/shared/chat/messages/steps.tsx";

import { renderWithApp } from "../../../support/render.tsx";

it("keeps collapsed results out of the tab order and restores focus on collapse", async () => {
  const user = userEvent.setup();
  renderWithApp(
    <ChatStepsBlock
      isBackgroundResponse={false}
      isCheckingBrowser={false}
      isRunningSteps={false}
      onJumpToBlock={vi.fn()}
      steps={[{ kind: "search", state: "done", res: ["Матрицы"], links: ["/algebra/01/"] }]}
    />,
  );
  const toggle = screen.getByRole("button", { expanded: false });
  const link = screen.getByRole("link");
  // jsdom does not take the content of an inert element out of the tab order.
  expect(link.closest("[inert]")).not.toBeNull();
  await user.click(toggle);
  expect(link.closest("[inert]")).toBeNull();
  link.focus();
  fireEvent.click(toggle);
  expect(toggle).toHaveFocus();
  expect(link.closest("[inert]")).not.toBeNull();
});

it("returns focus from a result when the response ends automatically", () => {
  const RunningSteps = () => {
    const [running, setRunning] = useState(true);
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setRunning(false);
          }}
        >
          Finish
        </button>
        <ChatStepsBlock
          isBackgroundResponse={false}
          isCheckingBrowser={false}
          isRunningSteps={running}
          onJumpToBlock={vi.fn()}
          steps={[{ kind: "search", state: "done", res: ["Матрицы"], links: ["/algebra/01/"] }]}
        />
      </>
    );
  };
  renderWithApp(<RunningSteps />);
  screen.getByRole("link").focus();
  fireEvent.click(screen.getByText("Finish"));
  expect(screen.getByRole("button", { expanded: false })).toHaveFocus();
});
