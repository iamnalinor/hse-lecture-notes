import type { LegalCatalog, LegalDocEntry } from "./schemas.ts";

export const LEGAL_SCOPE = "legal";
export const LEGAL_CRUMB = "Документы";
export const LEGAL_TITLE = "Правовые документы";
export const LEGAL_DESCRIPTION =
  "Официальные локальные акты НИУ ВШЭ в действующих редакциях: ПОПАТКУС, отчисление, академ, переводы, ПУД, плагиат и ИИ, стипендии, скидки и переход на бюджет.";

const RU_SHORT_MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "мая",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

/** Formats an ISO date (`YYYY-MM-DD`) concisely for metadata rows (`28 апр 2026`). */
export const formatLegalDate = (iso: string | undefined): string | undefined => {
  if (iso === undefined) {
    return undefined;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  if (match === null) {
    return iso;
  }
  const month = RU_SHORT_MONTHS[Number(match[2]) - 1];
  return month === undefined ? iso : `${String(Number(match[3]))}\u{A0}${month}\u{A0}${match[1]}`;
};

export const legalDocRevisionDate = (doc: LegalDocEntry): string | undefined =>
  doc.lastAmendmentDate ?? doc.effectiveDate ?? doc.adoptedDate;

export const findLegalDoc = (
  catalog: LegalCatalog | undefined,
  slug: string | undefined,
): LegalDocEntry | undefined =>
  slug === undefined ? undefined : catalog?.documents.find((entry) => entry.slug === slug);

/** Shortens the full legal name of HSE to «НИУ ВШЭ» in page headings so titles stay readable. */
export const shortenLegalHeading = (title: string): string =>
  title
    .replaceAll(
      "Федерального государственного автономного образовательного учреждения высшего образования «Национальный исследовательский университет «Высшая школа экономики»»",
      "НИУ ВШЭ",
    )
    .replaceAll("Национального исследовательского университета «Высшая школа экономики»", "НИУ ВШЭ")
    .replaceAll('Национального исследовательского университета "Высшая школа экономики"', "НИУ ВШЭ")
    .replaceAll("Национальном исследовательском университете «Высшая школа экономики»", "НИУ ВШЭ")
    .replaceAll('Национальном исследовательском университете "Высшая школа экономики"', "НИУ ВШЭ")
    .replaceAll("Национальный исследовательский университет «Высшая школа экономики»", "НИУ ВШЭ");
