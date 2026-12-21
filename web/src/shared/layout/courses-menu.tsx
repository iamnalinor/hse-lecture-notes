import { useLocation } from "react-router";

import { COURSES } from "#web/domain/courses.ts";
import { paths } from "#web/domain/paths.ts";

import { NavMenu } from "./nav-menu.tsx";

export const CoursesMenu = () => {
  const { pathname } = useLocation();
  const active = COURSES.find(
    (course) => pathname === `/${course.id}` || pathname.startsWith(`/${course.id}/`),
  );
  return (
    <NavMenu
      isActive={active !== undefined}
      items={COURSES.map((course) => ({
        caption: course.lecturer,
        id: course.id,
        isCurrent: course.id === active?.id,
        title: course.name,
        to: paths.course(course.id),
      }))}
      label={active?.short ?? "Курсы"}
    />
  );
};
