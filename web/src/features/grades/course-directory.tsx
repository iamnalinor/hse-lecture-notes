import { paths } from "#web/domain/paths.ts";
import { NIS_ID, type PudBlock, type PudIndexEntry } from "#web/domain/pud.ts";
import { CheckIcon, ChevronIcon } from "#web/shared/ui/icons.tsx";
import { PudLink } from "#web/shared/ui/pud-link.tsx";

/** Where the courses are listed: the main page of the calculator or the picker inside it. */
type Place = "menu" | "page";

const ROW = {
  menu: "min-h-9 rounded-md px-3 py-1.5 hover:bg-wash pointer-coarse:min-h-11",
  page: "min-h-14 border-b border-rule py-2.5 hover:text-def",
} as const;

const TITLE = { menu: "text-subhead", page: "text-body/snug font-semibold" } as const;

const HEADING = {
  menu: "px-3 pt-1 text-footnote font-semibold text-muted",
  page: "mb-1 text-title3 font-bold tracking-tight text-ink",
} as const;

const LIST = { menu: "", page: "grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3" } as const;

type Listed = {
  /** Closes the picker. */
  readonly onPick?: (() => void) | undefined;
  readonly pickedId?: string | undefined;
  readonly place: Place;
};

const Course = ({ entry, onPick, pickedId, place }: Listed & { readonly entry: PudIndexEntry }) => {
  const isPicked = entry.id === pickedId;
  return (
    <PudLink
      aria-current={isPicked ? "page" : undefined}
      className={`group flex items-center gap-3 text-ink no-underline transition-colors duration-150 ${ROW[place]} ${isPicked ? "bg-wash font-semibold" : ""}`}
      onClick={onPick}
      preventScrollReset={place === "menu"}
      replace={place === "menu"}
      to={paths.calculator(entry.id)}
    >
      <span className={`min-w-0 flex-1 text-pretty ${TITLE[place]}`}>{entry.title}</span>
      {place === "page" ? (
        <span className="shrink-0 text-faint group-hover:text-def">
          <ChevronIcon size={18} />
        </span>
      ) : (
        isPicked && (
          <span className="shrink-0 text-ink">
            <CheckIcon size={16} />
          </span>
        )
      )}
    </PudLink>
  );
};

type Props = Listed & { readonly blocks: readonly PudBlock[] };

/** The courses with a formula in the blocks of the study plan, the research seminars last. */
export const CourseDirectory = ({ blocks, ...listed }: Props) => {
  const { place } = listed;
  return (
    <div className={place === "page" ? "space-y-10" : "divide-y divide-rule *:py-1.5"}>
      {blocks.map(({ entries, id, title }) => (
        <section aria-label={title === "" ? undefined : title} key={id}>
          {/* The menu is short: a line between the blocks of the plan is enough, only the seminars need a name. */}
          {title !== "" && (place === "page" || id === NIS_ID) && (
            <h2 className={HEADING[place]}>{title}</h2>
          )}
          <ul className={LIST[place]}>
            {entries.map((entry) => (
              <li key={entry.id}>
                <Course entry={entry} {...listed} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
