import { renderToString } from "katex";
import { useLayoutEffect, useRef } from "react";

import { useMacros } from "#web/api/queries.ts";
import { withGreekTitles } from "#web/domain/greek.ts";

import { watchEquationTag } from "./equation-tag.ts";
import { watchInlineMathScroll } from "./inline-math-scroll.ts";

type Props = { readonly display: boolean; readonly tex: string };

/**
Rendered formulas by macro table, then by mode and source. The same formula shows up again and again
(in a lecture, in search hits on every keystroke), and KaTeX parsing is the costly part.
*/
const cache = new WeakMap<object, Map<string, string>>();
const MAX_CACHED = 5000;

const rendered = (tex: string, isDisplay: boolean, macros: Readonly<Record<string, string>>) => {
  const byKey = cache.get(macros) ?? new Map<string, string>();
  cache.set(macros, byKey);
  const key = `${isDisplay ? "D" : "I"}${tex}`;
  const hit = byKey.get(key);
  if (hit !== undefined) {
    return hit;
  }
  const html = withGreekTitles(
    renderToString(tex, {
      displayMode: isDisplay,
      // KaTeX mutates the macro table (\gdef), so every call gets its own copy.
      macros: { ...macros },
      strict: "ignore",
      throwOnError: false,
    }),
  );
  if (byKey.size >= MAX_CACHED) {
    byKey.clear();
  }
  byKey.set(key, html);
  return html;
};

const Formula = ({ display, html }: { readonly display: boolean; readonly html: string }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return display || element === null ? undefined : watchInlineMathScroll(element);
  }, [display, html]);
  return (
    <span
      className={display ? "math-display" : "math-inline"}
      // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- KaTeX output of our own formulas, cached per formula
      dangerouslySetInnerHTML={{ __html: html }}
      ref={display ? undefined : ref}
    />
  );
};

/** A display formula with a number: the wrapper shows the number below when it does not fit (equation-tag.ts). */
const NumberedFormula = ({ html }: { readonly html: string }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return element === null ? undefined : watchEquationTag(element);
  }, [html]);
  return (
    <span className="math-numbered" ref={ref}>
      <Formula display html={html} />
    </span>
  );
};

/** KaTeX output is our own markup from a trusted source (the build), set as HTML. */
export const TexMath = ({ display, tex }: Props) => {
  const html = rendered(tex, display, useMacros());
  return display && html.includes('class="katex-tag"') ? (
    <NumberedFormula html={html} />
  ) : (
    <Formula display={display} html={html} />
  );
};
