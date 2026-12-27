import type { LegalCatalog, LegalDocEntry } from "./schemas.ts";

import { MONTHS } from "./dates.ts";

export const LEGAL_SCOPE = "legal";
/** The clause of POPATKUS about rounding, linked from the programs. */
export { default as ROUNDING_CLAUSE } from "../../../content/legal/rounding-clause.json" with {
  type: "json",
};
export const LEGAL_CRUMB = "Документы";
export const LEGAL_TITLE = "Правовые документы";
export const LEGAL_DESCRIPTION =
  "Официальные локальные акты НИУ ВШЭ в действующих редакциях: ПОПАТКУС, отчисление, академ, переводы, ПУД, плагиат и ИИ, стипендии, скидки и переход на бюджет.";

/** Formats an ISO date (`YYYY-MM-DD`) for metadata rows (`28 апреля 2026`). */
export const formatLegalDate = (iso: string | undefined): string | undefined => {
  if (iso === undefined) {
    return undefined;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  if (match === null) {
    return iso;
  }
  const month = MONTHS[Number(match[2]) - 1];
  return month === undefined ? iso : `${String(Number(match[3]))}\u{A0}${month}\u{A0}${match[1]}`;
};

export const legalDocRevisionDate = (doc: LegalDocEntry): string | undefined =>
  doc.lastAmendmentDate ?? doc.effectiveDate ?? doc.adoptedDate;

export const findLegalDoc = (
  catalog: LegalCatalog | undefined,
  slug: string | undefined,
): LegalDocEntry | undefined =>
  slug === undefined ? undefined : catalog?.documents.find((entry) => entry.slug === slug);
