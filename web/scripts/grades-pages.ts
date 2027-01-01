import type { PudIndexEntry } from "../src/domain/pud.ts";
import type { SitePage } from "../src/domain/seo.ts";

import {
  CALCULATOR_DESCRIPTION,
  CALCULATOR_TITLE,
  GRADES_DESCRIPTION,
  GRADES_TITLE,
} from "../src/domain/grades.ts";
import { GRADES_SCOPE } from "../src/domain/paths.ts";

const CALCULATOR_ROUTE = `${GRADES_SCOPE}/calculator`;

const calculatorPage = (entry: PudIndexEntry): SitePage => ({
  crumbs: [
    { name: GRADES_TITLE, route: GRADES_SCOPE },
    { name: CALCULATOR_TITLE, route: CALCULATOR_ROUTE },
  ],
  description: `${entry.title}: посчитать итоговую оценку по оценкам за элементы контроля.`,
  image: "site",
  keywords: ["калькулятор оценки", entry.title, "формула оценки", "ПИ ФКН"],
  name: `${entry.title}: калькулятор оценки`,
  pdf: undefined,
  route: `${CALCULATOR_ROUTE}/${entry.id}`,
  source: undefined,
});

/** The marks of a student, the calculator and its page for every course with a formula. */
export const gradesPages = (pud: readonly PudIndexEntry[]): SitePage[] => [
  {
    crumbs: [],
    description: GRADES_DESCRIPTION,
    image: "site",
    keywords: ["мои оценки", "оценки ПИ ФКН", "накопленная оценка"],
    name: GRADES_TITLE,
    pdf: undefined,
    route: GRADES_SCOPE,
    // The page itself is a form: agents get the description of the API behind it.
    source: "agents/grades.md",
  },
  {
    crumbs: [{ name: GRADES_TITLE, route: GRADES_SCOPE }],
    description: CALCULATOR_DESCRIPTION,
    image: "site",
    keywords: ["калькулятор оценки", "формула оценки", "ПИ ФКН"],
    name: CALCULATOR_TITLE,
    pdf: undefined,
    route: CALCULATOR_ROUTE,
    source: undefined,
  },
  ...pud.filter((entry) => entry.hasGrading).map((entry) => calculatorPage(entry)),
];
