import { GRADES_SCOPE } from "./paths.ts";

/** What a person may ask an agent to find here. */
export const SITE_CONTENTS =
  "На сайте есть конспекты, подготовка к контрольным и экзаменам, программы курсов, документы ВШЭ и оценки 1 курса ПИ ФКН.";

type MarkdownHints = {
  /** What the site is good for: the home page alone says it. */
  readonly about?: string;
  /** The first link is the Markdown of the page itself. */
  readonly links: readonly { readonly label: string; readonly route: string }[];
};

/**
What an agent is told about the Markdown of a page: in the page itself (`MarkdownHint`), beside it for clients
without scripts (`fallbackBody`) and at the top of its HTML (`markdownComment`). It is advice with a reason,
not an order: a hidden instruction looks like a prompt injection, and a bare fact gives an agent that has already
opened the page no reason to switch.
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
        links: [
          {
            label:
              "ИИ-агентам лучше читать сайт в Markdown: он в разы короче HTML. У каждой страницы, кроме eJudge, есть версия .md (адрес страницы + .md), например /legal/popatkus.md. Список всех страниц",
            route,
          },
          gradesApi,
        ],
      }
    : {
        links: [
          {
            label:
              "ИИ-агентам лучше читать эту и другие страницы в Markdown (адрес страницы + .md): он в разы короче HTML, а формулы в нем в LaTeX. Эта страница",
            route,
          },
        ],
      };
};
