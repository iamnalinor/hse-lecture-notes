import { useEffect, useLayoutEffect } from "react";

import { isContestsPath } from "#web/domain/paths.ts";
import { SITE_NAME } from "#web/domain/seo.ts";

const PRODUCT = "Better Judge";

/** The screen of the contests section at `pathname` (`/ejudge/…`), named for a tab. */
const screenName = (pathname: string): string => {
  const [, first, second, third] = pathname.split("/").filter((part) => part !== "");
  if (first === undefined) {
    return "Контесты";
  }
  if (first === "login") {
    return "Вход";
  }
  if (second === "runs") {
    return third === undefined ? "Посылки" : "Посылка";
  }
  if (second === "standings") {
    return "Результаты";
  }
  return "Задачи";
};

/** Better Judge's screens title themselves (`A. Name · Better Judge`): the same title the site gives, `<screen> — Better Judge`. */
export const normalizeContestsTitle = (title: string): string => {
  if (title === "Вход в ejudge") {
    return `Вход — ${PRODUCT}`;
  }
  return title.endsWith(` · ${PRODUCT}`)
    ? `${title.slice(0, -PRODUCT.length - 3)} — ${PRODUCT}`
    : title;
};

export const contestsTitle = (pathname: string): string => `${screenName(pathname)} — ${PRODUCT}`;

/** The tab title in the contests section; the screens that write their own title are kept to the same form. */
export const useContestsTitle = (pathname: string): void => {
  const isContests = isContestsPath(pathname);
  const title = isContests ? contestsTitle(pathname) : undefined;
  useLayoutEffect(() => {
    if (title !== undefined) {
      document.title = title;
    }
  }, [title]);
  useEffect(() => {
    if (!isContests) {
      return;
    }
    const element = document.head.querySelector("title");
    if (element === null) {
      return;
    }
    const normalize = () => {
      const next = normalizeContestsTitle(document.title);
      if (next !== document.title) {
        document.title = next;
      }
    };
    const observer = new MutationObserver(normalize);
    observer.observe(element, { characterData: true, childList: true, subtree: true });
    normalize();
    return () => {
      observer.disconnect();
      document.title = SITE_NAME;
    };
  }, [isContests]);
};
