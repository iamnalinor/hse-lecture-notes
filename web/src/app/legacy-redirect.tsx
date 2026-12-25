import { useEffect } from "react";
import { Navigate, useParams } from "react-router";

import { notFound, useCourse } from "#web/api/use-course.ts";
import { resolveLecture } from "#web/domain/lectures.ts";
import { paths } from "#web/domain/paths.ts";
import { pdfUrl } from "#web/shared/ui/pdf-link.tsx";

const DOCUMENT_PDF = /^(?<course>[a-z]+)_(?<doc>[a-z0-9_]+)\.pdf$/u;

/**
PDFs are named by `week_id` (`/pdf/<course>_<week_id>.pdf`), and a renamed slug leaves the old file
missing: Pages answers with the shell, and this route sends the reader on to the PDF of the lecture
with the same number. A prep page that no longer has a PDF opens itself. A file that is missing under its
current name is a real 404, not a loop.
*/
export const LegacyPdfRedirect = () => {
  const { file = "" } = useParams();
  const match = DOCUMENT_PDF.exec(file)?.groups;
  const { info, lectures, preps } = useCourse(match?.["course"]);
  const resolved = resolveLecture(lectures, match?.["doc"] ?? "");
  const target = resolved === undefined || resolved.exact ? undefined : resolved.entry.weekId;
  useEffect(() => {
    if (target !== undefined) {
      // `#page=N` of a PDF link survives the move.
      globalThis.location.replace(`${pdfUrl(info.id, target)}${globalThis.location.hash}`);
    }
  }, [info.id, target]);
  const prep = preps.find(({ id, pdf }) => id === match?.["doc"] && pdf === false);
  if (prep !== undefined) {
    return <Navigate replace to={paths.prep(info.id, prep.id)} />;
  }
  return target === undefined ? notFound() : null;
};

/** The syllabus of a course used to be its document, `/<course>/program/`. */
export const LegacyProgramRedirect = () => {
  const { hasSyllabus, info } = useCourse(useParams()["course"]);
  return hasSyllabus ? <Navigate replace to={paths.pud(info.id)} /> : notFound();
};
