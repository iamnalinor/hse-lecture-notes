import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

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
});
