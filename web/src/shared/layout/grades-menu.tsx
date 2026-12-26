import { useLocation } from "react-router";

import {
  CALCULATOR_TITLE,
  GRADES_SECTION,
  GRADES_TITLE,
  studentLabel,
} from "#web/domain/grades.ts";
import { isInSection, paths } from "#web/domain/paths.ts";
import { useStudent } from "#web/shared/grading/student.ts";

import { NavMenu } from "./nav-menu.tsx";

export const GradesMenu = () => {
  const { pathname } = useLocation();
  const student = useStudent();
  const isSection = isInSection(paths.grades(), pathname);
  const isCalculator = isInSection(paths.calculator(), pathname);
  return (
    <NavMenu
      isActive={isSection}
      items={[
        {
          caption: student === undefined ? "Баллы за каждую работу" : studentLabel(student),
          id: "grades",
          isCurrent: isSection && !isCalculator,
          title: GRADES_TITLE,
          to: paths.grades(),
        },
        {
          caption: "Итог по любому курсу",
          id: "calculator",
          isCurrent: isCalculator,
          title: CALCULATOR_TITLE,
          to: paths.calculator(),
        },
      ]}
      label={isCalculator ? CALCULATOR_TITLE : GRADES_SECTION}
    />
  );
};
