import { z } from "zod";

import titleFormat from "../../../content/legal/title-format.json" with { type: "json" };
import { addDays } from "./dates.ts";

/** The build (`pipeline/build.py`) writes snake_case JSON; the schemas expose camelCase. */

const LectureEntrySchema = z
  .object({
    date: z.string(),
    lecture: z.number(),
    /** Front matter `synced`: what the note was checked against (this year's lecture, seminars); empty if nothing. */
    synced: z.array(z.enum(["lecture", "seminars"])).default([]),
    title: z.string(),
    week_id: z.string(),
  })
  .transform(({ week_id: weekId, ...rest }) => ({ ...rest, weekId }));
export type LectureEntry = z.infer<typeof LectureEntrySchema>;

/**
A page that prepares for a test, a colloquium or a quiz (`content/prep/<course>/krN.md`, `colloqN.md`,
`quiz_<slug>.md`): `id` is `kr1`, `colloq1`, `quiz_o_symbols`…, `quizNumber` and `topic` — the number and topic
of a quiz (front matter `quiz_number`, `quiz_topic`, only quizzes have them), `date` is the test day (for a colloquium — the first day of its window),
`activeUntil` — its last day, the last one it is shown as upcoming, `highlightFrom` — the first day the prep is drawn in the accent colour, through `activeUntil`
(front matter `highlight_from`, two weeks before `date` by default), `cheatsheets` — variants of its cheatsheet PDF (print variants `1side`, `2side`, layouts `columns`, `cards`, `table`), empty when there is none,
The days come from the course syllabus (`content/pud/<course>.yaml`), a quiz has them in its front matter.
A prep without `date` (the day is not announced yet) has none of the three days, but `when` — the time in
the words of the syllabus («модуль 3»): it is listed on the course page, neutral, never on the home page.
The build lists the preps of a course in the order of their events.
`bank` — the page has a ticket bank (`bank.json`, see `TicketBankSchema`) and shows the variant generator.
`archived` — no buttons lead to the page (front matter `archived`), it stays reachable by URL and search.
`pdf: false` — the page has no PDF.
*/
/** Default accent lead before the event day; the build uses the same (`HIGHLIGHT_DAYS` in `pipeline/notes_build/site_data.py`). */
const HIGHLIGHT_DAYS = 14;

const PrepEntrySchema = z
  .object({
    active_until: z.string().nullish(),
    archived: z.boolean().optional(),
    bank: z.boolean().optional(),
    cheatsheets: z.array(z.string()).default([]),
    date: z.string().nullish(),
    highlight_from: z.string().nullish(),
    id: z.string(),
    pdf: z.boolean().optional(),
    quiz_number: z.number().nullish(),
    quiz_topic: z.string().nullish(),
    title: z.string(),
    when: z.string().optional(),
  })
  .transform(
    ({
      active_until: activeUntil,
      date,
      highlight_from: highlightFrom,
      quiz_number: quizNumber,
      quiz_topic: quizTopic,
      ...rest
    }) => {
      const named = {
        ...rest,
        ...(!(quizNumber === null || quizNumber === undefined) && { quizNumber }),
        ...(!(quizTopic === null || quizTopic === undefined) && { topic: quizTopic }),
      };
      return date === null || date === undefined
        ? named
        : {
            ...named,
            activeUntil: activeUntil ?? date,
            date,
            highlightFrom: highlightFrom ?? addDays(date, -HIGHLIGHT_DAYS),
          };
    },
  );
export type PrepEntry = z.infer<typeof PrepEntrySchema>;

const LegalAppendixSchema = z.object({
  number: z.number().nullish(),
  size: z.string().default(""),
  title: z.string(),
  url: z.string(),
});
export type LegalAppendix = z.infer<typeof LegalAppendixSchema>;

const LegalGroupSchema = z.object({
  id: z.string(),
  title: z.string(),
});

// Only older build artifacts need title formatting when read.
// eslint-disable-next-line security/detect-non-literal-regexp -- the pattern is checked into content/legal/title-format.json
const legalTitlePattern = new RegExp(titleFormat.pattern, "giu");
const LegalTitleSchema = z.union([
  z.object({ title: z.string() }),
  z.object({ official_title: z.string() }).transform(({ official_title: title }) => ({
    title: title.replaceAll(legalTitlePattern, () => titleFormat.replacement),
  })),
]);

const LegalDocEntrySchema = z
  .object({
    adopted_date: z.string().nullish(),
    aliases: z.array(z.string()).default([]),
    effective_date: z.string().nullish(),
    external_appendices: z.array(LegalAppendixSchema).default([]),
    group: z.string(),
    last_amendment_date: z.string().nullish(),
    scope_note: z.string().default(""),
    short_title: z.string(),
    slug: z.string(),
    status: z.enum(["active", "expired"]).default("active"),
    summary: z.string().default(""),
    url: z.string(),
  })
  .and(LegalTitleSchema)
  .transform(
    ({
      adopted_date: adoptedDate,
      effective_date: effectiveDate,
      external_appendices: externalAppendices,
      last_amendment_date: lastAmendmentDate,
      scope_note: scopeNote,
      short_title: shortTitle,
      ...rest
    }) => ({
      ...rest,
      ...(adoptedDate !== null && adoptedDate !== undefined && { adoptedDate }),
      ...(effectiveDate !== null && effectiveDate !== undefined && { effectiveDate }),
      externalAppendices,
      ...(lastAmendmentDate !== null && lastAmendmentDate !== undefined && { lastAmendmentDate }),
      scopeNote,
      shortTitle,
    }),
  );
export type LegalDocEntry = z.infer<typeof LegalDocEntrySchema>;

const LegalCatalogSchema = z.object({
  documents: z.array(LegalDocEntrySchema).default([]),
  groups: z.array(LegalGroupSchema).default([]),
});
export type LegalCatalog = z.infer<typeof LegalCatalogSchema>;

export const CatalogSchema = z.object({
  lectures: z.record(z.string(), z.array(LectureEntrySchema)),
  legal: LegalCatalogSchema.default({ documents: [], groups: [] }),
  preps: z.record(z.string(), z.array(PrepEntrySchema)).default({}),
  /** Courses and seminars with a syllabus page, `/programs/<id>/`. */
  programs: z.array(z.string()).default([]),
});

export type Catalog = z.infer<typeof CatalogSchema>;

const PageSeoSchema = z.object({
  created: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  modified: z.string().optional(),
});
export const PageSeoIndexSchema = z.record(z.string(), PageSeoSchema);

const LabelTypeSchema = z.enum([
  "axiom",
  "corollary",
  "definition",
  "equation",
  "example",
  "figure",
  "lemma",
  "problem",
  "proposition",
  "remark",
  "section",
  "theorem",
]);

const LabelSchema = z
  .object({
    id: z.string(),
    lecture: z.number(),
    name: z.string(),
    number: z.string(),
    tag: z.string().optional(),
    title: z.string(),
    type: LabelTypeSchema,
    week_id: z.string(),
  })
  .transform(({ week_id: weekId, ...rest }) => ({ ...rest, weekId }));
export type Label = z.infer<typeof LabelSchema>;

/** course → label id → label */
export const LabelIndexSchema = z.record(z.string(), z.record(z.string(), LabelSchema));
export type LabelIndex = z.infer<typeof LabelIndexSchema>;

const TocItemSchema = z.object({ id: z.string(), level: z.number(), text: z.string() });
export type TocItem = z.infer<typeof TocItemSchema>;

export const DocMetaSchema = z
  .object({
    course_name: z.string().optional(),
    date: z.string().optional(),
    date_ru: z.string(),
    kind: z.enum(["extra", "legal", "notes", "prep", "theory"]),
    lecture: z.number(),
    title: z.string(),
    toc: z.array(TocItemSchema),
  })
  .transform(({ course_name: courseName, date_ru: dateRu, ...rest }) => ({
    ...rest,
    ...(courseName !== undefined && { courseName }),
    dateRu,
  }));
export type DocMeta = z.infer<typeof DocMetaSchema>;

/** `search.json`: the plain text of every document, one entry per section or block. */
const SearchEntrySchema = z.object({
  anchor: z.string(),
  course: z.string(),
  /** Only for a note outside the catalog (`course` is `extra/<course>`): its course has no catalog entry. */
  course_name: z.string().exactOptional(),
  doc: z.string(),
  excerpt: z.string().exactOptional(),
  heading: z.string(),
  lecture: z.number(),
  text: z.string(),
});
export type SearchEntry = z.infer<typeof SearchEntrySchema>;
export const SearchIndexSchema = z.array(SearchEntrySchema);

/**
`<course>/<prep>/bank.json` (from `content/prep/<course>/<prep>-bank.yaml`): the ticket format, topic titles
(sections `sec:<prep>:<topic>` of the page) and the questions. `text` and `answer` are HTML fragments
(formulas as `span.math`, references as `a.ref`); `refs` are the blocks that answer the question and
the document each lives in (a lecture `week_id` or the prep page itself).
*/
const TicketRefSchema = z.object({ doc: z.string(), id: z.string() });

const TicketQuestionSchema = z.object({
  answer: z.string(),
  id: z.string(),
  kind: z.string(),
  refs: z.array(TicketRefSchema),
  /** Full walkthrough; `answer` is then the idea with the result, or empty in theory: this is the answer. `refs` are links. */
  solution: z.string().default(""),
  text: z.string(),
  topic: z.string(),
});

const TicketPartSchema = z.object({
  count: z.number(),
  /** The questions are items а), б)… of one numbered task. */
  joint: z.boolean().default(false),
  kind: z.string(),
  points: z.string(),
  /** Answers of this kind show the proofs that follow the referenced statements. */
  proofs: z.boolean().default(false),
  title: z.string(),
});

/** A part of an official list of theory questions: the place in it is the official number. */
const QuestionListSchema = z.object({ questions: z.array(z.string()), title: z.string() });

/** A ticket item with variants (`one_of` in the bank): the generator takes one of them at random. */
const TicketChoiceSchema = z
  .object({ one_of: z.array(z.array(TicketPartSchema)).min(2) })
  .transform(({ one_of: oneOf }) => ({ oneOf }));

const TopicGroupSchema = z.object({ title: z.string(), topics: z.array(z.string()) });

export const TicketBankSchema = z
  .object({
    /** Official lists of a theory kind; without them the kind is one list in the order of `questions`. */
    lists: z.record(z.string(), z.array(QuestionListSchema)).default({}),
    questions: z.array(TicketQuestionSchema),
    ticket: z.array(z.union([TicketPartSchema, TicketChoiceSchema])),
    /** Topics by the parts of the course; without them the filter is one flat list. */
    topic_groups: z.array(TopicGroupSchema).default([]),
    /** Topics are also sections of the page (`sec:<prep>:<topic>`), so a question can link to its own. */
    topic_sections: z.boolean().default(true),
    topics: z.record(z.string(), z.string()),
  })
  .transform(({ topic_groups: topicGroups, topic_sections: topicSections, ...rest }) => ({
    ...rest,
    topicGroups,
    topicSections,
  }));
export type TicketBank = z.infer<typeof TicketBankSchema>;
export type TicketQuestion = z.infer<typeof TicketQuestionSchema>;
export type TicketRef = z.infer<typeof TicketRefSchema>;

export const MacrosSchema = z.record(z.string(), z.string());

/** `offline-manifest.json`, written by `scripts/build-sw.ts` (see `offline.ts`). */
const OfflineDocSchema = z.object({
  files: z.array(z.string()),
  id: z.string(),
  kind: z.enum(["legal", "notes", "prep", "program", "theory"]),
});

export const OfflineManifestSchema = z.object({
  docs: z.array(OfflineDocSchema),
  files: z.record(z.string(), z.string()),
  precache: z.array(z.string()),
  sizes: z.record(z.string(), z.number()).optional(),
  version: z.string(),
});
