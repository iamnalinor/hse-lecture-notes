import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { SiteLayout } from "#web/app/app-shell.tsx";
import { GreekHint } from "#web/app/greek-hint.tsx";
import { TexMath } from "#web/shared/reader/tex-math.tsx";

vi.mock("#web/api/queries.ts", () => ({ useMacros: () => ({}) }));

it("leaves hover, references and selected formulas alone and handles newly rendered letters", async () => {
  const view = render(<GreekHint />);
  view.rerender(
    <>
      <GreekHint />
      <p>
        <TexMath display={false} tex={String.raw`\xi`} />
        <a data-ref="root" href="#root">
          <TexMath display={false} tex={String.raw`\beta`} />
        </a>
      </p>
    </>,
  );
  const letter = screen.getByTitle("кси");
  const isReleaseAllowed = (node: HTMLElement, pointerType: string) =>
    fireEvent.pointerUp(node, { isPrimary: true, pointerType });
  expect(isReleaseAllowed(letter, "mouse")).toBe(true);
  expect(isReleaseAllowed(screen.getByTitle("бета"), "touch")).toBe(true);
  expect(screen.queryByRole("tooltip")).toBeNull();
  const selection = document.getSelection();
  selection?.selectAllChildren(letter);
  expect(isReleaseAllowed(letter, "touch")).toBe(true);
  expect(selection?.toString()).toBe("ξ");
  expect(screen.queryByRole("tooltip")).toBeNull();
  selection?.removeAllRanges();
  expect(isReleaseAllowed(letter, "touch")).toBe(true);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("кси");
  fireEvent.scroll(document);
  expect(screen.queryByRole("tooltip")).toBeNull();
  isReleaseAllowed(letter, "touch");
  await screen.findByRole("tooltip");
  view.rerender(<GreekHint />);
  await waitFor(() => {
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

it("clears a hint on navigation even when the letter stays mounted without scrolling", async () => {
  render(
    <MemoryRouter>
      <SiteLayout />
      <TexMath display={false} tex={String.raw`\xi`} />
      <Link to="/other">Next</Link>
    </MemoryRouter>,
  );
  const letter = screen.getByTitle("кси");
  fireEvent.pointerUp(letter, { isPrimary: true, pointerType: "touch" });
  await screen.findByRole("tooltip");
  fireEvent.click(screen.getByText("Next"));
  await waitFor(() => {
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
  expect(letter).toBeInTheDocument();
});
