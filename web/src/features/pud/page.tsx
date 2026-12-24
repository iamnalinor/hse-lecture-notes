import type { ComponentType } from "react";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";

import { pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { paths } from "#web/domain/paths.ts";
import { modulesLabel, PUD_TITLE, type PudPage } from "#web/domain/pud.ts";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { AstraHead } from "./head-astra.tsx";
import { NeonHead } from "./head-neon.tsx";
import { SplitHead } from "./head-split.tsx";
import { credits, HeadAction, ModuleChips } from "./parts.tsx";
import { ClassicBody } from "./variant-classic.tsx";
import { DocumentBody } from "./variant-document.tsx";
import { PlanBody, PlanSections } from "./variant-plan.tsx";
import { SummaryBody } from "./variant-summary.tsx";
import { useVariant, VariantSwitch } from "./variant-switch.tsx";
import { TimelineBody } from "./variant-timeline.tsx";

const VARIANTS = [
  { id: "h1", label: "Шапка: Клод" },
  { id: "h2", label: "Шапка: Астра" },
  { id: "h3", label: "Шапка: Неон" },
  { id: "n", label: "Сейчас" },
  { id: "d", label: "Как было" },
  { id: "a", label: "Сводка" },
  { id: "b", label: "Документ" },
  { id: "c", label: "Шкала" },
] as const;

const BODIES = {
  a: SummaryBody,
  b: DocumentBody,
  c: TimelineBody,
  d: ClassicBody,
  h1: PlanSections,
  h2: PlanSections,
  h3: PlanSections,
  n: PlanBody,
} as const;

/** Title blocks to choose from; the other variants keep the common one. */
const HEADS: Partial<Record<string, ComponentType<{ readonly page: PudPage }>>> = {
  h1: SplitHead,
  h2: AstraHead,
  h3: NeonHead,
};

const Meta = ({ page }: { readonly page: PudPage }) => (
  <span className="flex flex-wrap gap-x-4 gap-y-1">
    {page.group === "nis" && <span>Научно-исследовательский семинар</span>}
    <span>{modulesLabel(page.modules)}</span>
    {page.credits > 0 && <span>{credits(page.credits)}</span>}
    {page.status !== "обязательный" && <span>{page.status}</span>}
  </span>
);

/** Under the title of the new design: the modules, and that the course is a choice when it is one. */
const PlanMeta = ({ page }: { readonly page: PudPage }) => {
  const kind = page.group === "nis" ? "Научно-исследовательский семинар по выбору" : page.status;
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <ModuleChips modules={page.modules} />
      {kind !== "обязательный" && <span>{kind}</span>}
    </span>
  );
};

const metaOf = (variant: string, page: PudPage) => {
  if (variant === "n") {
    return <PlanMeta page={page} />;
  }
  return variant === "a" ? undefined : <Meta page={page} />;
};

export const Component = () => {
  const id = useParams()["pudId"] ?? "";
  const index = useQuery(pudIndexQuery).data;
  if (index?.every((entry) => entry.id !== id) === true) {
    notFound();
  }
  const page = usePudPage(id);
  const variant = useVariant(VARIANTS);
  useDocumentTitle(`${page.title} · План учебной дисциплины`);
  useScrollToHash();
  const Body = BODIES[variant];
  const Head = HEADS[variant];

  return (
    <DocPage
      actions={<HeadAction page={page} />}
      course="pud"
      courseName={PUD_TITLE}
      heading={page.title}
      hero={Head === undefined ? undefined : <Head page={page} />}
      hideCurrent
      meta={metaOf(variant, page)}
      pageName={page.title}
      parentTo={paths.pudList()}
    >
      <Body page={page} />
      <VariantSwitch variants={VARIANTS} />
    </DocPage>
  );
};
