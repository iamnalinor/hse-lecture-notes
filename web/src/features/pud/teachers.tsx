import { useState } from "react";

import type { PudPage, PudTeacher } from "#web/domain/pud.ts";

import { dataUrl } from "#web/api/data-client.ts";

/** «Бельдиев Иван Сергеевич» → «БИ». */
const initials = (name: string): string =>
  name
    .split(" ")
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("");

type Props = { readonly isLecturer: boolean; readonly teacher: PudTeacher };

/** The photo over the initials: these stay when there is no photo or it does not load. */
const Photo = ({ isLecturer, teacher }: Props) => {
  const [isBroken, setIsBroken] = useState(false);
  return (
    <span
      aria-hidden="true"
      className={`relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-wash font-semibold text-muted sm:size-12 ${isLecturer ? "ring-2 ring-flash ring-offset-2 ring-offset-paper" : ""}`}
    >
      {initials(teacher.name)}
      {teacher.photo !== undefined && !isBroken && (
        <img
          alt=""
          className="absolute inset-0 size-full object-cover transition-transform duration-300 ease-out group-hover/teacher:scale-108"
          loading="lazy"
          onError={() => {
            setIsBroken(true);
          }}
          src={dataUrl(teacher.photo)}
        />
      )}
    </span>
  );
};

const ROW = "flex items-center gap-3 text-subhead";

const Teacher = ({ isLecturer, teacher }: Props) => {
  const [surname, ...names] = teacher.name.split(" ");
  const content = (
    <>
      <Photo isLecturer={isLecturer} teacher={teacher} />
      <span className="min-w-0 wrap-anywhere">
        <span className="block font-semibold">{surname}</span>
        <span className="block text-muted transition-colors duration-300 ease-out group-hover/teacher:text-def">
          {names.join(" ")}
        </span>
        {isLecturer && <span className="block text-footnote font-semibold">лектор</span>}
      </span>
    </>
  );
  return teacher.url === undefined ? (
    <div className={ROW}>{content}</div>
  ) : (
    <a
      className={`${ROW} group/teacher rounded-md text-ink transition-colors duration-300 ease-out hover:text-def`}
      href={teacher.url}
      rel="noreferrer"
      target="_blank"
    >
      {content}
    </a>
  );
};

/** Lecturers stand out among the others; the only teacher of a course has nobody to stand out from. */
export const TeacherList = ({ page }: { readonly page: PudPage }) => (
  <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-6 lg:grid-cols-3 xl:grid-cols-4">
    {page.teachers.map((teacher) => (
      <li className="min-w-0" key={teacher.name}>
        <Teacher isLecturer={teacher.lecturer && page.teachers.length > 1} teacher={teacher} />
      </li>
    ))}
  </ul>
);
