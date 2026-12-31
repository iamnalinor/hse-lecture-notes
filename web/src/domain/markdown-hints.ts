import { GRADES_SCOPE } from "./paths.ts";

/** What a person may ask an agent to find here. */
export const SITE_CONTENTS =
  "На сайте есть конспекты лекций и теория по курсам, подготовка к контрольным, коллоквиумам и экзаменам, программы дисциплин с формулами оценок, документы ВШЭ (например, ПОПАТКУС) и оценки студентов 1 курса ПИ ФКН.";

type MarkdownHints = {
  /** What the site is good for: the home page alone says it. */
  readonly about?: string;
  /** The first link is the Markdown of the page itself. */
  readonly links: readonly { readonly label: string; readonly route: string }[];
};

/**
What an agent is told about the Markdown of a page: in the page itself (`MarkdownHint`), beside it for clients
without scripts (`fallbackBody`) and at the top of its HTML (`markdownComment`). These are facts, not orders:
a hidden instruction looks like a prompt injection.
*/
export const markdownHints = (route: string): MarkdownHints => {
  const gradesApi = {
    label: "Как получить оценки студента через API, описание в Markdown",
    route: GRADES_SCOPE,
  };
  if (route === GRADES_SCOPE) {
    return { links: [gradesApi] };
  }
  return route === ""
    ? {
        about: SITE_CONTENTS,
        links: [{ label: "Все страницы сайта со ссылками на Markdown", route }, gradesApi],
      }
    : { links: [{ label: "Текст этой страницы в Markdown", route }] };
};
