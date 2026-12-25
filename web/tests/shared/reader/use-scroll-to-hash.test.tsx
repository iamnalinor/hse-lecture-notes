import { describe, expect, it, vi } from "vitest";

import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";

import { renderWithApp } from "../../support/render.tsx";

const Probe = () => {
  useScrollToHash();
  return (
    <>
      <section id="об-экзамене">
        <h1>Об экзамене</h1>
      </section>
      <section id="sec:lec02:gauss">
        <h2>Метод Гаусса</h2>
        <details>
          <summary>Доказательство.</summary>
          <div>
            <p id="proof:lec02:step">Шаг доказательства.</p>
          </div>
        </details>
      </section>
    </>
  );
};

describe("useScrollToHash", () => {
  it("opens the encoded exam overview citation saved in older answers", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const view = renderWithApp(<Probe />, {
      route: `/algebra/exam1#sec:exam1:${encodeURIComponent("об-экзамене")}`,
    });
    expect(view.getByRole("heading", { name: "Об экзамене" })).toHaveClass("flash");
    expect(scroll).toHaveBeenCalled();
  });

  it("does not open a folded proof when jumping to a regular lecture section heading", () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderWithApp(<Probe />, {
      route: { hash: "#sec:lec02:gauss", key: "sec:lec02:gauss", pathname: "/algebra/02" },
    });

    const section = document.querySelector('[id="sec:lec02:gauss"]');
    const proof = section?.querySelector<HTMLDetailsElement>("details");
    const heading = section?.querySelector("h2");
    expect(proof?.open).toBe(false);
    expect(heading).toHaveClass("flash");
  });

  it("still opens a folded proof when jumping to an anchor inside it", () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderWithApp(<Probe />, {
      route: { hash: "#proof:lec02:step", key: "proof:lec02:step", pathname: "/algebra/02" },
    });

    const proof = document
      .querySelector('[id="sec:lec02:gauss"]')
      ?.querySelector<HTMLDetailsElement>("details");
    expect(proof?.open).toBe(true);
  });
});
