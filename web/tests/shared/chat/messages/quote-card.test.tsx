import { expect, it } from "vitest";

import { ChatQuoteCard } from "#web/shared/chat/messages/quote-card.tsx";

import { renderWithApp } from "../../../support/render.tsx";

// A display formula with a number becomes inline `$…$` in a quote; KaTeX allows `\tag` only in display
// mode and showed the whole source in red (owner's screenshots, 30.11.2026).
it.each([
  String.raw`$e^{i\varphi} := \cos \varphi + i \sin \varphi. \tag{11.41}$`,
  String.raw`Пусть $z_k = \sqrt[n]{\rho}\,(\cos\psi_k), \qquad k = 0, \dots, n - 1, \tag*{(11.34)}$ где`,
  String.raw`$a = b \tag{\mathrm{11.}2}$`,
])("renders a numbered formula of a quote without a KaTeX error: %s", (tex) => {
  const view = renderWithApp(<ChatQuoteCard quote={{ label: "Определение 11.40", tex }} />);
  expect(view.container.querySelector(".katex-error")).toBeNull();
  expect(view.container.querySelector(".katex")).not.toBeNull();
  expect(view.container.querySelector(".ai-quote-txt")?.textContent).toContain("11.");
});
