import type { PudPage } from "#web/domain/pud.ts";

const H2 = "mt-14 mb-4 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";
const H3 = "mt-8 mb-2 text-title3 font-semibold text-ink";

export const Rules = ({ page }: { readonly page: PudPage }) => (
  <section aria-labelledby="rules">
    <h2 className={H2} id="rules">
      Как сдавать
    </h2>
    {page.rules.map((rule) => (
      <div key={rule.title}>
        <h3 className={H3}>{rule.title}</h3>
        <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-body text-pretty text-ink">
          {rule.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    ))}
  </section>
);

export const Content = ({ page }: { readonly page: PudPage }) => {
  const hasTopics = page.sections.some((section) => section.topics !== undefined);
  return (
    <section aria-labelledby="content">
      <h2 className={H2} id="content">
        Содержание
      </h2>
      <ol
        className={`max-w-[68ch] list-decimal space-y-2 pl-6 text-body text-pretty text-ink marker:text-muted ${hasTopics ? "space-y-3" : ""}`}
      >
        {page.sections.map((section) => (
          <li key={section.title}>
            {hasTopics ? <span className="font-semibold">{section.title}.</span> : section.title}
            {section.topics !== undefined && ` ${section.topics}`}
          </li>
        ))}
      </ol>
    </section>
  );
};
