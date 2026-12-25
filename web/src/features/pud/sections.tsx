import type { PudPage } from "#web/domain/pud.ts";

import { Grading } from "./grading.tsx";
import { TeacherList } from "./teachers.tsx";

const H2 = "mb-5 text-title2 font-bold tracking-tight text-ink";
const SECTION = "mt-14 scroll-mt-6";
/** A label on the left, its text on the right: the one grid of the page. */
const PAIR = "grid gap-x-6 gap-y-1.5 sm:grid-cols-[13rem_minmax(0,1fr)]";

const Rules = ({ page }: { readonly page: PudPage }) =>
  page.rules.length > 0 && (
    <section aria-labelledby="rules" className={SECTION}>
      <h2 className={H2} id="rules">
        Как сдавать
      </h2>
      <div className="divide-y divide-rule border-y border-rule">
        {page.rules.map((rule) => (
          <div className={`${PAIR} py-5`} key={rule.title}>
            <h3 className="text-body font-semibold text-pretty text-ink">{rule.title}</h3>
            <ul className="space-y-2.5 text-body text-pretty text-ink">
              {rule.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );

/** One look for every syllabus: some give only the names of the sections, others also what is in them. */
const Content = ({ page }: { readonly page: PudPage }) =>
  page.sections.length > 0 && (
    <section aria-labelledby="content" className={SECTION}>
      <h2 className={H2} id="content">
        Содержание
      </h2>
      <ol className="list-decimal gap-x-14 pl-7 text-subhead text-pretty text-ink marker:text-muted marker:tabular-nums sm:columns-2">
        {page.sections.map((section) => (
          <li className="mb-2.5 break-inside-avoid pl-1" key={section.title}>
            {section.title}
            {section.topics !== undefined && (
              <span className="block text-muted">{section.topics}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );

const Teachers = ({ page }: { readonly page: PudPage }) =>
  page.teachers.length > 0 && (
    <section aria-labelledby="teachers" className={SECTION}>
      <h2 className={H2} id="teachers">
        {page.teachers.length === 1 ? "Преподаватель" : "Преподаватели"}
      </h2>
      <TeacherList page={page} />
    </section>
  );

export const PudSections = ({ page }: { readonly page: PudPage }) => (
  <>
    <Grading page={page} />
    <Rules page={page} />
    <Teachers page={page} />
    <Content page={page} />
  </>
);
