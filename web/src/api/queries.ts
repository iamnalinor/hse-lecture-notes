import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";

import { CurriculumSchema } from "#web/domain/curriculum.ts";
import { FRAGMENT_HEAD } from "#web/domain/fragment-policy.ts";
import { PudIndexSchema, PudPageSchema } from "#web/domain/pud.ts";
import {
  CatalogSchema,
  DocMetaSchema,
  LabelIndexSchema,
  MacrosSchema,
  PageSeoIndexSchema,
  SearchIndexSchema,
  TicketBankSchema,
} from "#web/domain/schemas.ts";

import { fetchJson, fetchText } from "./data-client.ts";

// The data only changes with a deploy: never refetch within a visit. The worker serves it from the cache
// without a network too, so a query must run while offline: a paused one would never reach the worker.
const STATIC = { gcTime: Infinity, networkMode: "always", staleTime: Infinity } as const;

export const catalogQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("courses.json", CatalogSchema),
  queryKey: ["catalog"],
});

/**
The study plan: the section of the home page and the module dates of the course pages. An optional file:
without it the section is hidden and the lectures of a course are one plain list.
*/
export const curriculumQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("curriculum.json", CurriculumSchema),
  queryKey: ["curriculum"],
  retry: false,
  throwOnError: false,
});

/** The list of course syllabi: optional for the pages that only link to it, `/programs/` itself shows a failed load. */
export const pudIndexQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("pud/index.json", PudIndexSchema),
  queryKey: ["pud"],
  retry: false,
  throwOnError: false,
});

export const pudPageQuery = (id: string) =>
  queryOptions({
    ...STATIC,
    queryFn: async () => await fetchJson(`pud/${id}.json`, PudPageSchema),
    queryKey: ["pud", id],
  });

export const labelIndexQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("index.json", LabelIndexSchema),
  queryKey: ["labels"],
});

export const macrosQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("katex-macros.json", MacrosSchema),
  queryKey: ["macros"],
});

export const pageSeoQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("page-seo.json", PageSeoIndexSchema),
  queryKey: ["page-seo"],
  retry: false,
  throwOnError: false,
});

/** Two megabytes of text: fetched only when the search is opened. */
export const searchIndexQuery = queryOptions({
  ...STATIC,
  queryFn: async () => await fetchJson("search.json", SearchIndexSchema),
  queryKey: ["search"],
});

export const docMetaQuery = (course: string, docId: string) =>
  queryOptions({
    ...STATIC,
    queryFn: async () => await fetchJson(`${course}/${docId}/meta.json`, DocMetaSchema),
    queryKey: ["meta", course, docId],
  });

export const fragmentQuery = (course: string, docId: string) =>
  queryOptions({
    ...STATIC,
    queryFn: async () => {
      const html = await fetchText(`${course}/${docId}/fragment.html`);
      return html.startsWith(FRAGMENT_HEAD) ? html.slice(FRAGMENT_HEAD.length) : html;
    },
    queryKey: ["fragment", course, docId],
  });

/** The variant generator's bank of a preparation page; loaded when the generator is shown. */
export const ticketBankQuery = (course: string, prepId: string) =>
  queryOptions({
    ...STATIC,
    throwOnError: false,
    queryFn: async () => await fetchJson(`${course}/${prepId}/bank.json`, TicketBankSchema),
    queryKey: ["bank", course, prepId],
  });

export const useCatalog = () => useSuspenseQuery(catalogQuery).data;
export const usePudPage = (id: string) => useSuspenseQuery(pudPageQuery(id)).data;
export const useLabelIndex = () => useSuspenseQuery(labelIndexQuery).data;
export const useMacros = () => useSuspenseQuery(macrosQuery).data;
export const useDocMeta = (course: string, docId: string) =>
  useSuspenseQuery(docMetaQuery(course, docId)).data;
export const useFragment = (course: string, docId: string) =>
  useSuspenseQuery(fragmentQuery(course, docId)).data;
