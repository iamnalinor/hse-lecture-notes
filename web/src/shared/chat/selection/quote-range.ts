export const nodeToElement = (node: Node): Element | null =>
  node instanceof Element ? node : node.parentElement;

const mathForNode = (node: Node): Element | null | undefined => {
  const element = nodeToElement(node);
  return (
    element?.closest(".nb-eq[data-number]") ??
    element?.closest(".math-inline, .math-display, .katex")
  );
};

export const expandToMath = (range: Range): Range => {
  const cloned = range.cloneRange();
  const k1 = mathForNode(cloned.startContainer);
  const k2 = mathForNode(cloned.endContainer);
  if (k1 !== null && k1 !== undefined) {
    cloned.setStartBefore(k1);
  }
  if (k2 !== null && k2 !== undefined) {
    cloned.setEndAfter(k2);
  }
  return cloned;
};

const unnumberedSource = (node: Element): string => {
  const annotation = node.querySelector("annotation");
  const original = annotation?.textContent.trim() ?? node.textContent.trim();
  const number = node.closest<HTMLElement>(".nb-eq")?.dataset["number"] ?? "";
  const tag = String.raw`\tag{${number}}`;
  return number !== "" && original.endsWith(tag)
    ? original.slice(0, -tag.length).trimEnd()
    : original;
};

const writeMathSource = (node: Element): void => {
  const src = unnumberedSource(node);
  if (src === "") {
    return;
  }
  const isDisplay =
    node.classList.contains("math-display") || node.closest(".katex-display") !== null;
  node.replaceWith(document.createTextNode(isDisplay ? ` $${src}$ ` : `$${src}$`));
};

export const rangeToTeX = (range: Range): string => {
  const frag = range.cloneContents();
  for (const mathNode of frag.querySelectorAll(".math-inline, .math-display, .katex")) {
    writeMathSource(mathNode);
  }
  for (const noise of frag.querySelectorAll(
    'a[href^="#"]:not(.ref), .sr-only, summary, .ai-code-head, .ai-copy-failure',
  )) {
    noise.remove();
  }
  for (const block of frag.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, pre, .ai-math")) {
    block.append(" ");
  }
  return frag.textContent.replaceAll(/\s+/g, " ").trim();
};
