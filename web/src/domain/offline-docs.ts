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

const kindOf = (id: string): OfflineDocKind => {
  const at = id.lastIndexOf("/");
  const [course, doc] = [id.slice(0, at), id.slice(at + 1)];
  if (course === LEGAL_SCOPE) {
    return "legal";
  }
  if (course === PUD_SCOPE) {
    return "program";
  }
  if (isPrepId(doc)) {
    return "prep";
  }
  return isCourseDoc(doc) ? doc : "notes";
};

const NOT_A_DOC = "";

const idOf = (file: string): string => {
  if (file.startsWith(PUD_DIR)) {
    const pud = PUD_FILE.exec(file)?.groups?.["doc"];
    return pud === undefined || pud === PUD_INDEX ? NOT_A_DOC : `${PUD_SCOPE}/${pud}`;
  }
  const { course, doc } = DOC_FILE.exec(file)?.groups ?? {};
  return course === undefined || doc === undefined ? NOT_A_DOC : `${course}/${doc}`;
};

export const offlineDocs = (paths: readonly string[]): readonly OfflineDoc[] =>
  [...Map.groupBy(paths, idOf)]
    .filter(([id]) => id !== NOT_A_DOC)
    .map(([id, files]) => ({ files, id, kind: kindOf(id) }));
