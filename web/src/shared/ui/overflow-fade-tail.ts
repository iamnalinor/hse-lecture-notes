const FADE_WORD = "fadeWord";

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

const inlineWord = (child: ChildNode, range: Range, bottom: number): HiddenWord | undefined => {
  const isHighlighted = child instanceof HTMLElement && child.tagName === "MARK";
  const content = isHighlighted ? child.firstChild : child;
  const value = content instanceof Text ? wordBelow(range, content, bottom) : undefined;
  return value === undefined ? undefined : { highlighted: isHighlighted, value };
};

const firstHiddenWord = (text: HTMLElement, bottom: number): HiddenWord | undefined => {
  const range = document.createRange();
  for (const child of text.childNodes) {
    const word = inlineWord(child, range, bottom);
    if (word !== undefined) {
      return word;
    }
    if (
      child instanceof HTMLElement &&
      child.tagName !== "MARK" &&
      child.getBoundingClientRect().top >= bottom
    ) {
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
  const { dataset } = tail;
  const { bottom, end, width } = edge;
  const word = width - end >= 8 ? firstHiddenWord(text, bottom) : undefined;
  if (word === undefined) {
    Reflect.deleteProperty(dataset, FADE_WORD);
    return end;
  }
  dataset[FADE_WORD] = word.value;
  tail.toggleAttribute("data-fade-highlighted", word.highlighted);
  tail.style.setProperty("inset-inline-start", `calc(${String(end)}px + 0.25em)`);
  return width;
};
