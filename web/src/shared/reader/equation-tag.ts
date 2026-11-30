/**
An equation number (`\tag`) next to a display formula. KaTeX pins it to the right edge of the column, so a
formula that is too wide runs under it, or scrolls sideways with the number out of sight. As amsmath does in the
PDF, a number that does not fit on the formula's line goes to a line of its own, at the right: the wrapper
`.math-numbered` gets `data-tag-below` with the number's text and shows it under the formula's scroll box, outside
its fading edges (prose.css). Checked again whenever the column changes width: a phone, a popover, the chat.
*/

/** The least space between a centred formula and its number, px. */
export const TAG_GAP = 16;

type Widths = {
  /** The width the formula is centred in. */
  readonly container: number;
  /** The formula itself, without the number. */
  readonly formula: number;
  /** The number; 0 when there is none. */
  readonly tag: number;
};

export const isTagBelow = ({ container, formula, tag }: Widths): boolean =>
  tag > 0 && (container - formula) / 2 < tag + TAG_GAP;

const width = (element: Element): number => element.getBoundingClientRect().width;

/** The formula's line: KaTeX puts the formula in `.katex-base` boxes and the number in `.katex-tag`. */
const measure = (html: HTMLElement): Widths => {
  const bases = [...html.querySelectorAll(":scope > .katex-base")];
  const left = Math.min(...bases.map((base) => base.getBoundingClientRect().left));
  const right = Math.max(...bases.map((base) => base.getBoundingClientRect().right));
  const tag = html.querySelector(":scope > .katex-tag");
  return {
    container: html.clientWidth,
    formula: bases.length > 0 ? right - left : 0,
    tag: tag === null ? 0 : width(tag),
  };
};

/** The number's text when it goes below the formula, `undefined` when it stays on the formula's line. */
const tagBelow = (wrapper: Element): string | undefined => {
  const html = wrapper.querySelector<HTMLElement>(".katex-html");
  return html !== null && isTagBelow(measure(html))
    ? (html.querySelector(":scope > .katex-tag")?.textContent ?? "")
    : undefined;
};

const place = (wrapper: Element): void => {
  if (!(wrapper instanceof HTMLElement)) {
    return;
  }
  const { dataset } = wrapper;
  const text = tagBelow(wrapper);
  if (text === undefined) {
    delete dataset["tagBelow"];
  } else {
    dataset["tagBelow"] = text;
  }
};

/**
The wrappers on screen. A font that loads changes the formula's width but not the wrapper's size, which is all
ResizeObserver sees: every wrapper is placed again when a font finishes loading.
*/
const watched = new Set<HTMLElement>();
const shared: { observer?: ResizeObserver } = {};

const start = (): ResizeObserver => {
  // `document.fonts` is missing in some embedded browsers: the numbers then keep their first place.
  if ("fonts" in document) {
    document.fonts.addEventListener("loadingdone", () => {
      for (const wrapper of watched) {
        place(wrapper);
      }
    });
  }
  return new ResizeObserver((entries) => {
    for (const entry of entries) {
      place(entry.target);
    }
  });
};

/** Places the number of `element` now and on every resize; returns the cleanup. */
export const watchEquationTag = (element: HTMLElement): (() => void) => {
  if (typeof ResizeObserver === "undefined") {
    // Without it the number is placed once, as the page first lays out.
    place(element);
    return () => undefined;
  }
  shared.observer ??= start();
  const { observer } = shared;
  watched.add(element);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer.unobserve(element);
  };
};
