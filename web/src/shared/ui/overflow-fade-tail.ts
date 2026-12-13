type HiddenWord = { readonly value: string; readonly highlighted: boolean };

const wordBelow = (range: Range, content: Text, bottom: number): string | undefined => {
  for (const word of content.data.matchAll(/\S+/gu)) {
    range.setStart(content, word.index);
    range.setEnd(content, word.index + word[0].length);
    const first = range.getClientRects()[0];
    if (first !== undefined && (first.top + first.bottom) / 2 >= bottom) {
      return word[0];
    }
  }
  return undefined;
};

const firstHiddenWord = (text: HTMLElement, bottom: number): HiddenWord | undefined => {
  const range = document.createRange();
  for (const child of text.childNodes) {
    const highlighted = child instanceof HTMLElement && child.tagName === "MARK";
    const content = highlighted ? child.firstChild : child;
    if (content instanceof Text) {
      const value = wordBelow(range, content, bottom);
      if (value !== undefined) {
        return { value, highlighted };
      }
    } else if (child instanceof HTMLElement && child.getBoundingClientRect().top >= bottom) {
      return undefined;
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
  tail.setAttribute("data-fade-word", word.value);
  tail.toggleAttribute("data-fade-highlighted", word.highlighted);
  tail.style.setProperty("inset-inline-start", `calc(${String(end)}px + 0.25em)`);
  return width;
};
