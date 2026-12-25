/** Data of the built site (`dist/data/`) that the prerender needs beyond the catalog. */
import { fileURLToPath } from "node:url";

import type { ExtraDoc } from "./site-pages.ts";

import { type PudIndexEntry, PudIndexSchema } from "../src/domain/pud.ts";
import { DocMetaSchema } from "../src/domain/schemas.ts";

/** Notes outside the catalog, from `data/extra/<course>/<docId>/meta.json` of the built site. */
export const readExtraDocs = async (dist: URL): Promise<ExtraDoc[]> => {
  const docs: ExtraDoc[] = [];
  const metas = new Bun.Glob("data/extra/*/*/meta.json").scan({ cwd: fileURLToPath(dist) });
  for await (const path of metas) {
    const [course = "", docId = ""] = path.split("/").slice(2);
    const meta = DocMetaSchema.parse(await Bun.file(new URL(path, dist)).json());
    docs.push({ ...meta, course, courseName: meta.courseName ?? course, docId });
  }
  return docs.toSorted((a, b) => a.docId.localeCompare(b.docId));
};

/** The list of course syllabi from `data/pud/index.json` of the built site; none without the data. */
export const readPudIndex = async (dist: URL): Promise<PudIndexEntry[]> => {
  const file = Bun.file(new URL("data/pud/index.json", dist));
  return (await file.exists()) ? PudIndexSchema.parse(await file.json()) : [];
};
