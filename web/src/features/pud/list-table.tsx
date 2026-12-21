import { Link } from "react-router";

import { paths } from "#web/domain/paths.ts";
import { modulesLabel, type PudIndexEntry, type PudSplit } from "#web/domain/pud.ts";

import { Disclosure, ModuleStrip } from "./parts.tsx";

const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 sm:grid-cols-[minmax(0,1fr)_7rem_6rem_4rem]";

const Head = () => (
  <div className={`${GRID} border-b border-ink/80 pb-2 text-footnote font-semibold text-muted`}>
    <span>Курс</span>
    <span className="hidden grid-cols-4 gap-1 text-center sm:grid">
      {[1, 2, 3, 4].map((module) => (
        <span key={module}>{String(module)}</span>
      ))}
    </span>
    <span className="hidden sm:block">Модули</span>
    <span className="text-right">Кредиты</span>
  </div>
);

const Row = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <Link
    className={`${GRID} group min-h-13 border-b border-rule py-3 text-ink no-underline transition-colors hover:bg-wash/60`}
    to={paths.pud(entry.id)}
  >
    <span className="min-w-0">
      <span className="block text-body font-semibold group-hover:text-def">{entry.title}</span>
      <span className="text-footnote text-muted sm:hidden">{modulesLabel(entry.modules)}</span>
    </span>
    <span className="hidden sm:block">
      <ModuleStrip modules={entry.modules} />
    </span>
    <span className="hidden text-subhead text-muted sm:block">
      {modulesLabel(entry.modules).replace(/^Модули? /u, "")}
    </span>
    <span className="text-right text-body text-ink tabular-nums">
      {entry.credits > 0 ? String(entry.credits) : "—"}
    </span>
  </Link>
);

const H2 = "mt-12 mb-3 text-title3 font-bold tracking-tight text-ink";

/** List variant A: one table with a strip of the four modules; the seminars fold into one row. */
export const ListTable = ({ split }: { readonly split: PudSplit }) => (
  <>
    <Head />
    {split.courses.map((entry) => (
      <Row entry={entry} key={entry.id} />
    ))}
    {split.seminars.length > 0 && (
      <Disclosure
        summary={
          <span className="flex flex-wrap items-baseline gap-x-3">
            Научно-исследовательский семинар
            <span className="text-subhead font-normal text-muted">
              один из {String(split.seminars.length)}
            </span>
          </span>
        }
      >
        <div className="border-t border-rule pl-4 sm:pl-8">
          {split.seminars.map((entry) => (
            <Row entry={entry} key={entry.id} />
          ))}
        </div>
      </Disclosure>
    )}
    {split.noCredits.length > 0 && (
      <>
        <h2 className={H2}>Без кредитов</h2>
        <div className="border-t border-rule">
          {split.noCredits.map((entry) => (
            <Row entry={entry} key={entry.id} />
          ))}
        </div>
      </>
    )}
  </>
);
