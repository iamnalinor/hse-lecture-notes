import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { docMetaQuery, fragmentQuery } from "#web/api/queries.ts";
import { CourseDocument } from "#web/shared/reader/course-document.tsx";

import { renderWithApp } from "../../support/render.tsx";

const linkTo = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

it("offers the PDFs of the cheatsheets and a section of the page next to the document's own PDF", () => {
  renderWithApp(
    <CourseDocument
      course="discrete"
      courseName="Дискретная математика"
      docId="kr1"
      downloads={[
        { docId: "kr1-cheatsheet-1side", label: "Шпаргалка, 1 сторона" },
        { docId: "kr1-cheatsheet-2side", label: "Шпаргалка, 2 стороны" },
      ]}
      jump={{ hash: "ticket-generator", label: "К генератору билетов" }}
      pageName="Подготовка к КР-1"
      variant="prep"
    />,
    {
      route: "/discrete/kr1",
      data: [
        [docMetaQuery("discrete", "kr1").queryKey, { toc: [] }],
        [fragmentQuery("discrete", "kr1").queryKey, "<p>Текст</p>"],
      ],
    },
  );
  expect(linkTo("Шпаргалка, 1 сторона")).toBe("/pdf/discrete_kr1_cheatsheet_1side.pdf");
  expect(linkTo("Шпаргалка, 2 стороны")).toBe("/pdf/discrete_kr1_cheatsheet_2side.pdf");
  expect(linkTo("PDF")).toBe("/pdf/discrete_kr1.pdf");
  expect(linkTo("К генератору билетов")).toBe("/discrete/kr1#ticket-generator");
});

it("offers no PDF where the build makes none", () => {
  renderWithApp(
    <CourseDocument
      course="algebra"
      courseName="Алгебра"
      docId="exam1"
      hasPdf={false}
      pageName="Подготовка к экзамену 1"
      variant="prep"
    />,
    {
      route: "/algebra/exam1",
      data: [
        [docMetaQuery("algebra", "exam1").queryKey, { toc: [] }],
        [fragmentQuery("algebra", "exam1").queryKey, "<p>Текст</p>"],
      ],
    },
  );
  expect(screen.getByText("Текст")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "PDF" })).toBeNull();
});
