import { useParams } from "react-router";

import type { LegalAppendix } from "#web/domain/schemas.ts";

import { useCatalog, useDocMeta, useFragment } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import {
  findLegalDoc,
  formatLegalDate,
  LEGAL_CRUMB,
  LEGAL_SCOPE,
  LEGAL_TITLE,
  shortenLegalHeading,
} from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";
import { DocToc, useIsWideToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

const MetaParts = ({
  adopted,
  effective,
  revised,
}: {
  readonly adopted: string | undefined;
  readonly effective: string | undefined;
  readonly revised: string | undefined;
}) => (
  <span className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
    {effective !== undefined && <span>Вступил в силу {effective}</span>}
    {effective === undefined && adopted !== undefined && <span>Утвержден {adopted}</span>}
    {revised !== undefined && <span>Редакция от {revised}</span>}
  </span>
);

const ExternalAppendices = ({ appendices }: { readonly appendices: readonly LegalAppendix[] }) => {
  if (appendices.length === 0) {
    return null;
  }
  return (
    <section className="mt-14 border-t border-rule pt-7">
      <h2 className="mb-3 text-title3 font-bold text-ink">Другие приложения на hse.ru</h2>
      <ul className="space-y-2 text-subhead">
        {appendices.map((appendix) => (
          <li key={appendix.url}>
            <a
              className="text-def underline-offset-3 hover:underline"
              href={appendix.url}
              rel="noreferrer"
              target="_blank"
            >
              {appendix.title}
            </a>
            {appendix.size !== "" && (
              <span className="ml-2 text-footnote text-muted">({appendix.size})</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export const Component = () => {
  const { docId } = useParams();
  const catalog = useCatalog();
  const doc = findLegalDoc(catalog.legal, docId) ?? notFound();
  useDocumentTitle(`${doc.shortTitle} · ${LEGAL_TITLE}`);

  const meta = useDocMeta(LEGAL_SCOPE, doc.slug);
  const html = useFragment(LEGAL_SCOPE, doc.slug);
  useScrollToHash();
  const isWide = useIsWideToc();

  const adopted = formatLegalDate(doc.adoptedDate);
  const effective = formatLegalDate(doc.effectiveDate);
  const revised = formatLegalDate(doc.lastAmendmentDate);

  return (
    <DocPage
      actions={
        <a
          aria-label="Оригинал на hse.ru"
          className={BUTTON_SECONDARY}
          href={doc.url}
          rel="noreferrer"
          target="_blank"
        >
          <ArrowUpRightIcon size={16} />
          Оригинал
        </a>
      }
      aside={isWide && <DocToc caption="Содержание" hasProgress toc={meta.toc} />}
      course={LEGAL_SCOPE}
      courseName={LEGAL_CRUMB}
      heading={shortenLegalHeading(doc.officialTitle)}
      hideByline
      meta={<MetaParts adopted={adopted} effective={effective} revised={revised} />}
      pageName={doc.shortTitle}
      parentTo={paths.legal()}
    >
      {doc.status !== "active" && (
        <p className="mt-6 rounded-lg border border-red/30 bg-red-soft px-4 py-3 text-subhead text-red-deep">
          На сайте НИУ ВШЭ этот документ отмечен как утративший силу. Проверь актуальную редакцию по
          ссылке на оригинал.
        </p>
      )}
      {doc.scopeNote !== "" && (
        <p className="mt-6 rounded-lg bg-wash px-4 py-3 text-subhead text-muted">{doc.scopeNote}</p>
      )}

      <div className="hse-legal-prose mt-4">
        <FragmentView
          course={LEGAL_SCOPE}
          docId={doc.slug}
          html={html}
          lecture={undefined}
          variant="legal"
        />
      </div>

      <ExternalAppendices appendices={doc.externalAppendices} />

      <TocSheet caption="Содержание" hasProgress toc={meta.toc} />
    </DocPage>
  );
};
