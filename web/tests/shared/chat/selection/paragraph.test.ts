import { afterEach, expect, it } from "vitest";

import { selectParagraphOnTripleClick } from "#web/shared/chat/selection/paragraph.ts";

afterEach(() => {
  globalThis.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

it.each([
  [
    "assistant list",
    '<div class="ai-answer"><ul><li>До <span>x</span> после.</li><li>Соседний пункт.</li></ul></div>',
  ],
  [
    "assistant heading",
    '<div class="ai-answer"><h2>До <span>x</span> после.</h2><p>Соседний абзац.</p></div>',
  ],
  [
    "notes list",
    '<div class="prose-notes"><ol><li>До <span>x</span> после.</li><li>Соседний пункт.</li></ol></div>',
  ],
  [
    "table cell",
    '<div class="prose-notes"><table><tbody><tr><td>До <span>x</span> после.</td><td>Соседняя ячейка.</td></tr></tbody></table></div>',
  ],
  [
    "definition",
    '<div class="prose-notes"><dl><dt>Термин</dt><dd>До <span>x</span> после.</dd></dl></div>',
  ],
  [
    "agent step label",
    '<div class="ai-steps"><div class="ai-step-label">До <span>x</span> после.</div><div class="ai-step-label">Соседний шаг.</div></div>',
  ],
  [
    "agent step results",
    '<div class="ai-steps"><div class="ai-step-res"><a href="/calculus/quiz">До <span>x</span> после.</a></div><div class="ai-step-res">Соседний результат.</div></div>',
  ],
  ["user message", '<div class="ai-bubble">До <span>x</span> после.</div>'],
  [
    "quote",
    '<div class="ai-quote"><span class="ai-quote-src">Источник</span><span class="ai-quote-txt">До <span>x</span> после.</span></div>',
  ],
])("selects the whole %s across inline elements without adjacent blocks", (_label, html) => {
  document.body.append(document.createRange().createContextualFragment(html));
  const inline = document.querySelector("span:not(.ai-quote-src, .ai-quote-txt)");
  if (inline === null) {
    throw new Error("missing inline text");
  }
  document.addEventListener("mousedown", selectParagraphOnTripleClick, { once: true });
  inline.dispatchEvent(
    new MouseEvent("mousedown", { detail: 3, button: 0, bubbles: true, cancelable: true }),
  );
  expect(globalThis.getSelection()?.toString()).toBe("До x после.");
});

it.each([
  '<div class="ai-answer"><pre><code>До <span>x</span> после.</code></pre></div>',
  '<div class="prose-notes"><div contenteditable="true"><p>До <span>x</span> после.</p></div></div>',
  "<button>До <span>x</span> после.</button>",
])("preserves native selection in code, editors and interface controls: %s", (html) => {
  document.body.append(document.createRange().createContextualFragment(html));
  const inline = document.querySelector("span");
  if (inline === null) {
    throw new Error("missing inline text");
  }
  const range = document.createRange();
  range.selectNodeContents(inline);
  globalThis.getSelection()?.addRange(range);
  document.addEventListener("mousedown", selectParagraphOnTripleClick, { once: true });
  const event = new MouseEvent("mousedown", {
    detail: 3,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  inline.dispatchEvent(event);
  expect(globalThis.getSelection()?.toString()).toBe("x");
  expect(event.defaultPrevented).toBe(false);
});

it("selects the whole figure caption from a click on its number", () => {
  document.body.append(
    document
      .createRange()
      .createContextualFragment(
        '<div class="prose-notes"><figure><img alt="" src="x.png"><figcaption><span class="nb-fig-num">Рис. 1</span> text <span class="katex">x</span> tail</figcaption></figure></div>',
      ),
  );
  const number = document.querySelector(".nb-fig-num");
  if (number === null) {
    throw new Error("missing figure number");
  }
  document.addEventListener("mousedown", selectParagraphOnTripleClick, { once: true });
  number.dispatchEvent(
    new MouseEvent("mousedown", { detail: 3, button: 0, bubbles: true, cancelable: true }),
  );
  expect(globalThis.getSelection()?.toString()).toBe("Рис. 1 text x tail");
});
