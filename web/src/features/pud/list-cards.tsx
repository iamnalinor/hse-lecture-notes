import { Link } from "react-router";

import { paths } from "#web/domain/paths.ts";
import { modulesLabel, type PudIndexEntry, type PudSplit } from "#web/domain/pud.ts";

import { credits, ModuleStrip } from "./parts.tsx";

const H2 = "mt-14 mb-4 flex items-baseline gap-3 text-title2 font-bold tracking-tight text-ink";

const Card = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <Link
    className="group flex flex-col rounded-3xl border border-rule bg-card p-5 text-ink no-underline transition-[border-color,box-shadow] hover:border-def/60 hover:shadow-md"
    to={paths.pud(entry.id)}
  >
    <span className="text-title3 font-bold tracking-tight group-hover:text-def">{entry.title}</span>
    {entry.summary !== undefined && (
      <span className="mt-2 line-clamp-3 text-subhead text-pretty text-muted">{entry.summary}</span>
    )}
    <span className="mt-auto flex items-center justify-between gap-3 pt-5 text-footnote text-muted">
      <span className="flex items-center gap-3">
        <ModuleStrip modules={entry.modules} />
        {modulesLabel(entry.modules)}
      </span>
      {entry.credits > 0 && <span>{credits(entry.credits)}</span>}
    </span>
  </Link>
);

const Chip = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <Link
    className="flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-wash px-4 py-3 text-body text-ink no-underline transition-colors hover:bg-def-soft hover:text-def"
    to={paths.pud(entry.id)}
  >
    {entry.title}
    <span className="shrink-0 text-footnote text-muted">{modulesLabel(entry.modules)}</span>
  </Link>
);

/** List variant B: cards with what each course is about; the seminars as a choice of chips. */
export const ListCards = ({ split }: { readonly split: PudSplit }) => (
  <>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {split.courses.map((entry) => (
        <Card entry={entry} key={entry.id} />
      ))}
    </div>
    {split.seminars.length > 0 && (
      <section>
        <h2 className={H2}>
          Научно-исследовательский семинар
          <span className="text-body font-normal text-muted">выбирается один</span>
        </h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {split.seminars.map((entry) => (
            <Chip entry={entry} key={entry.id} />
          ))}
        </div>
      </section>
    )}
    {split.noCredits.length > 0 && (
      <section>
        <h2 className={H2}>Без кредитов</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {split.noCredits.map((entry) => (
            <Chip entry={entry} key={entry.id} />
          ))}
        </div>
      </section>
    )}
  </>
);
