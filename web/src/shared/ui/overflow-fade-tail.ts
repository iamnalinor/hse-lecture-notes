type HiddenWord = { readonly value: string; readonly highlighted: boolean };

const firstHiddenWord = (text: HTMLElement, bottom: number): HiddenWord | undefined => {
  const range = document.createRange();
  for (const child of text.childNodes) {
    const highlighted = child instanceof HTMLElement && child.tagName === "MARK";
    const content = highlighted ? child.firstChild : child;
    if (!(content instanceof Text)) {
      if (child instanceof HTMLElement && child.getBoundingClientRect().top >= bottom) {
        return undefined;
      }
      continue;
    }
    for (const word of content.data.matchAll(/\S+/gu)) {
      range.setStart(content, word.index);
      range.setEnd(content, word.index + word[0].length);
      const first = range.getClientRects()[0];
      if (first !== undefined && (first.top + first.bottom) / 2 >= bottom) {
        return { value: word[0], highlighted };
      }
    }
  }
  return undefined;
};

export const fillFadeTail = (
  tail: HTMLElement,
  text: HTMLElement,
  edge: { readonly bottom: number; readonly end: number; readonly width: number },
): number => {
  const { bottom, end, width } = edge;
  const word = width - end >= 8 ? firstHiddenWord(text, bottom) : undefined;
  if (word === undefined) {
    tail.removeAttribute("data-fade-word");
    return end;
  }
  const { dataset, style } = tail;
  dataset["fadeWord"] = word.value;
  tail.toggleAttribute("data-fade-highlighted", word.highlighted);
  style.insetInlineStart = `calc(${String(end)}px + 0.25em)`;
  return width;
};
