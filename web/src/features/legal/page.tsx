import { useCatalog } from "#web/api/queries.ts";
import { LEGAL_TITLE } from "#web/domain/legal.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { LegalDocList } from "#web/shared/ui/legal-list.tsx";

export const Component = () => {
  const { legal } = useCatalog();
  useDocumentTitle(LEGAL_TITLE);

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <header className="border-b border-rule pb-7">
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {LEGAL_TITLE}
        </h1>
      </header>

      <div className="mt-10 space-y-12">
        {legal.groups.map((group) => {
          const docs = legal.documents.filter((doc) => doc.group === group.id);
          if (docs.length === 0) {
            return null;
          }
          return (
            <section key={group.id}>
              <h2 className="mb-4 text-title3 font-bold tracking-tight text-ink">{group.title}</h2>
              <LegalDocList docs={docs} />
            </section>
          );
        })}
      </div>
    </div>
  );
};
