import { type RefObject, useEffect } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router";

import { keepInPlace } from "#web/shared/reader/keep-in-place.ts";

type Place = { readonly list: string; readonly question: string; readonly top: number };

/** Where the reader followed a link from, by the key of the history entry. */
const places = new Map<string, Place>();

const questionOf = (link: Element | null): HTMLElement | null =>
  link?.closest<HTMLElement>("[data-question]") ?? null;

/** Inside a block that skips its offscreen layout a position is a guess, and Safari never corrects it. */
const layOut = (question: Element, list: Element): void => {
  for (
    let block = question.parentElement;
    block !== null && block !== list;
    block = block.parentElement
  ) {
    block.style.contentVisibility = "visible";
  }
};

/**
«Назад» from a lecture shows the question whose link was followed, at the same height. The scroll offset the
router restores is not enough: the list is long, and its heights are estimates until its parts are drawn.
*/
export const useReturnToQuestion = (list: string, ref: RefObject<HTMLElement | null>): void => {
  const { key } = useLocation();
  const isTraversal = useNavigationType() === NavigationType.Pop;

  useEffect(() => {
    const element = ref.current;
    const remember = ({ target }: MouseEvent): void => {
      const question = questionOf(target instanceof Element ? target.closest("a") : null);
      const id = question?.dataset["question"];
      if (question !== null && id !== undefined) {
        places.set(key, { list, question: id, top: question.getBoundingClientRect().top });
      }
    };
    element?.addEventListener("click", remember, { capture: true });
    return () => {
      element?.removeEventListener("click", remember, { capture: true });
    };
  }, [key, list, ref]);

  useEffect(() => {
    const place = places.get(key);
    if (!isTraversal || place?.list !== list) {
      return;
    }
    return keepInPlace(() => {
      const element = ref.current;
      const question = element?.querySelector(`[data-question="${CSS.escape(place.question)}"]`);
      if (element === null || question === null || question === undefined) {
        return false;
      }
      layOut(question, element);
      const shift = question.getBoundingClientRect().top - place.top;
      const isShifted = Math.abs(shift) > 1;
      if (isShifted) {
        globalThis.scrollBy({ behavior: "instant", top: shift });
      }
      return isShifted;
    });
  }, [isTraversal, key, list, ref]);
};
