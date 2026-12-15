import { type ReactNode, useLayoutEffect, useRef } from "react";

import { fillFadeTail } from "./overflow-fade-tail.ts";

type Props = {
  readonly children: ReactNode;
  readonly className?: string;
  readonly lines?: 2 | 3;
  readonly fillLastLine?: boolean;
  readonly title?: string;
};

const visibleLineEnd = (box: HTMLElement, text: HTMLElement): number => {
  const { bottom, height, left, right, width } = box.getBoundingClientRect();
  const lineHeight = Number(getComputedStyle(box).lineHeight.replace("px", ""));
  const lastLineTop = bottom - lineHeight * (height / box.clientHeight);
  const range = document.createRange();
  range.selectNodeContents(text);

  // The final visible line can end before the edge of the box, especially after wrapping.
  let end = left;
  for (const rect of range.getClientRects()) {
    const middle = (rect.top + rect.bottom) / 2;
    if (middle > lastLineTop && middle < bottom) {
      end = Math.max(end, Math.min(rect.right, right));
    }
  }
  return end > left ? (end - left) * (box.clientWidth / width) : box.clientWidth;
};

const measureClampedText = (text: HTMLElement) => {
  // Let the browser count wrapped lines so tall inline formulas keep their natural height.
  const fullHeight = text.getBoundingClientRect().height;
  text.style.setProperty("display", "-webkit-box");
  const height = getComputedStyle(text).height;
  const isOverflowing = text.getBoundingClientRect().height < fullHeight;
  text.style.removeProperty("display");
  return { height, isOverflowing };
};

export const OverflowFade = ({
  children,
  className,
  fillLastLine = false,
  lines,
  title,
}: Props) => {
  const boxRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const tailRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (box === null || text === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const measure = () => {
      if (lines === undefined) {
        box.toggleAttribute("data-overflowing", text.scrollWidth > box.clientWidth);
        return;
      }

      const { height, isOverflowing } = measureClampedText(text);
      box.style.setProperty("--overflow-fade-height", height);
      const tail = tailRef.current;
      if (isOverflowing) {
        const end = visibleLineEnd(box, text);
        const fadeEnd =
          tail === null
            ? end
            : fillFadeTail(tail, text, {
                bottom: box.getBoundingClientRect().bottom,
                end,
                width: box.clientWidth,
              });
        box.style.setProperty("--overflow-fade-end", `${String(fadeEnd)}px`);
      } else {
        tail?.removeAttribute("data-fade-word");
      }
      box.toggleAttribute("data-overflowing", isOverflowing);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(text);
    return () => {
      observer.disconnect();
    };
  }, [children, fillLastLine, lines]);

  return (
    <span
      className={className}
      data-fade-lines={lines}
      data-overflow-fade=""
      ref={boxRef}
      title={title}
    >
      <span data-fade-text="" ref={textRef}>
        {children}
      </span>
      {fillLastLine && <span aria-hidden="true" data-fade-tail="" ref={tailRef} />}
    </span>
  );
};
