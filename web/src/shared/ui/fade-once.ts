import type { AnimationEvent } from "react";

const forget = (event: AnimationEvent<HTMLElement>): void => {
  const element = event.currentTarget;
  if (event.target === element) {
    delete element.dataset["fadeIn"];
  }
};

/**
Fades in what has just replaced something. The mark goes away with the end of the animation: under a hidden tab it
would start again together with the fade of the tab, and the replaced question would appear later than the rest.
*/
export const fadeOnce = (isReplaced: boolean) =>
  isReplaced ? { "data-fade-in": "", onAnimationEnd: forget } : {};
