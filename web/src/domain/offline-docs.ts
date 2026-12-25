import type { OfflineDoc, OfflineDocKind } from "./offline.ts";

import { isCourseDoc } from "./course-docs.ts";
import { LEGAL_SCOPE } from "./legal.ts";
import { isPrepId } from "./preps.ts";
import { PUD_SCOPE } from "./pud.ts";

/**
The documents of the offline manifest by the files of the site data (`scripts/build-sw.ts`).
Kept out of `offline.ts`, which the service worker bundles.
*/

// data/<course>/<doc>/… (a lecture, the theory, a prep, a legal document); a note outside the catalog
// lives in data/extra/<course>/<doc>/, and `extra/<course>` is its course, as in its page path.
const DOC_FILE = /^data\/(?<course>extra\/[^/]+|[^/]+)\/(?<doc>[^/]+)\/.+$/u;
/** A syllabus is one file. The photos next to it are cached when seen: without them the page shows initials. */
const PUD_DIR = "data/pud/";
const PUD_FILE = /^data\/pud\/(?<doc>[^/]+)\.json$/u;
const PUD_INDEX = "index";

const kindOf = (course: string, doc: string): OfflineDocKind => {
  if (course === LEGAL_SCOPE) {
    return "legal";
  }
  if (isPrepId(doc)) {
    return "prep";
  }
  return isCourseDoc(doc) ? doc : "notes";
};

const docOf = (file: string): readonly OfflineDoc[] => {
  if (file.startsWith(PUD_DIR)) {
    const id = PUD_FILE.exec(file)?.groups?.["doc"];
    return id === undefined || id === PUD_INDEX
      ? []
      : [{ files: [file], id: `${PUD_SCOPE}/${id}`, kind: "program" }];
  }
  const { course, doc } = DOC_FILE.exec(file)?.groups ?? {};
  return course === undefined || doc === undefined
    ? []
    : [{ files: [file], id: `${course}/${doc}`, kind: kindOf(course, doc) }];
};

export const offlineDocs = (files: readonly string[]): readonly OfflineDoc[] => {
  const byId = Map.groupBy(
    files.flatMap((file) => docOf(file)),
    ({ id }) => id,
  );
  return [...byId.values()].flatMap(([first, ...rest]) =>
    first === undefined
      ? []
      : [{ ...first, files: [...first.files, ...rest.flatMap((part) => part.files)] }],
  );
};
