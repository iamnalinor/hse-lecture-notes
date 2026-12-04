import { Link } from "react-router";

import type { LegalDocEntry } from "#web/domain/schemas.ts";

import { formatLegalDate, legalDocRevisionDate } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";

type Props = {
  readonly docs: readonly LegalDocEntry[];
};

export const LegalDocList = ({ docs }: Props) => (
  <ul className="divide-y divide-rule border-y border-rule">
    {docs.map((doc) => {
      const revision = formatLegalDate(legalDocRevisionDate(doc));
      return (
        <li key={doc.slug}>
          <Link
            className="group flex min-h-11 flex-col gap-1 py-3.5 text-ink no-underline transition-colors hover:bg-wash/60 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-2"
            to={paths.legalDoc(doc.slug)}
          >
            <span className="min-w-0">
              <span className="block text-body font-semibold text-ink group-hover:text-def">
                {doc.shortTitle}
              </span>
              {doc.summary !== "" && (
                <span className="mt-0.5 block text-subhead text-muted">{doc.summary}</span>
              )}
            </span>
            {revision !== undefined && (
              <span className="shrink-0 text-footnote whitespace-nowrap text-muted tabular-nums">
                {revision}
              </span>
            )}
          </Link>
        </li>
      );
    })}
  </ul>
);
