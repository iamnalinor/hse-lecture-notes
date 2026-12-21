import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";

import { pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { paths } from "#web/domain/paths.ts";
import { modulesLabel, PUD_TITLE, type PudPage } from "#web/domain/pud.ts";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";

import { credits } from "./parts.tsx";
import { ClassicAside, ClassicBody } from "./variant-classic.tsx";
import { DocumentAside, DocumentBody } from "./variant-document.tsx";
import { SummaryBody } from "./variant-summary.tsx";
import { useVariant, VariantSwitch } from "./variant-switch.tsx";
import { TimelineBody } from "./variant-timeline.tsx";

const VARIANTS = [
  { id: "d", label: "Как было" },
  { id: "a", label: "Сводка" },
  { id: "b", label: "Документ" },
  { id: "c", label: "Шкала" },
] as const;

const BODIES = { a: SummaryBody, b: DocumentBody, c: TimelineBody, d: ClassicBody } as const;

const asideOf = (variant: string, page: PudPage) => {
  if (variant === "b") {
    return <DocumentAside page={page} />;
  }
  return variant === "d" ? <ClassicAside page={page} /> : undefined;
};

const Meta = ({ page }: { readonly page: PudPage }) => (
  <span className="flex flex-wrap gap-x-4 gap-y-1">
    {page.group === "nis" && <span>Научно-исследовательский семинар</span>}
    <span>{modulesLabel(page.modules)}</span>
    {page.credits > 0 && <span>{credits(page.credits)}</span>}
    {page.status !== "обязательный" && <span>{page.status}</span>}
  </span>
);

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

  return (
    <DocPage
      actions={
        <a className={BUTTON_SECONDARY} href={page.card} rel="noreferrer" target="_blank">
          <ArrowUpRightIcon size={16} />
          Карточка курса на hse.ru
        </a>
      }
      aside={asideOf(variant, page)}
      course="pud"
      courseName={PUD_TITLE}
      heading={page.title}
      meta={variant === "a" ? undefined : <Meta page={page} />}
      pageName={page.title}
      parentTo={paths.pudList()}
    >
      <Body page={page} />
      <VariantSwitch variants={VARIANTS} />
    </DocPage>
  );
};
