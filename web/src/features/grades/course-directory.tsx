import type { PudBlock, PudIndexEntry } from "#web/domain/pud.ts";

import { paths } from "#web/domain/paths.ts";
import { CheckIcon, ChevronIcon } from "#web/shared/ui/icons.tsx";
import { PudLink } from "#web/shared/ui/pud-link.tsx";

/** Where the courses are listed: the main page of the calculator or the picker inside it. */
type Place = "menu" | "page";

/** A row of the list: a link to a course or the fold of the seminars. */
const ROW = {
  menu: "min-h-11 rounded-md px-3 py-2 hover:bg-wash",
  page: "min-h-14 border-b border-rule py-2.5 hover:text-def",
} as const;

const TITLE = { menu: "text-subhead", page: "text-body/snug font-semibold" } as const;

type CourseProps = {
  readonly entry: PudIndexEntry;
  readonly onPick: (() => void) | undefined;
  readonly pickedId: string | undefined;
  readonly place: Place;
};

const Course = ({ entry, onPick, pickedId, place }: CourseProps) => {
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

type SeminarsProps = Omit<CourseProps, "entry"> & { readonly seminars: readonly PudIndexEntry[] };

/** Research seminars are opened rarely: folded, so the courses stay in sight. */
const Seminars = ({ seminars, ...rest }: SeminarsProps) => {
  const isPicked = seminars.some((entry) => entry.id === rest.pickedId);
  if (seminars.length === 0) {
    return null;
  }
  return (
    <details className="group/seminars" open={isPicked}>
      <summary
        className={`flex cursor-pointer list-none items-center gap-3 text-ink transition-colors duration-150 select-none [&::-webkit-details-marker]:hidden ${ROW[rest.place]}`}
      >
        <span className={`min-w-0 flex-1 ${TITLE[rest.place]}`}>
          НИС <span className="font-normal text-muted tabular-nums">{seminars.length}</span>
        </span>
        <span className="shrink-0 rotate-90 text-faint transition-transform duration-200 ease-out group-open/seminars:-rotate-90 motion-reduce:transition-none">
          <ChevronIcon size={18} />
        </span>
      </summary>
      <ul className={rest.place === "page" ? "grid gap-x-10 pl-5 sm:grid-cols-2 sm:pl-8" : "pl-3"}>
        {seminars.map((entry) => (
          <li key={entry.id}>
            <Course entry={entry} {...rest} />
          </li>
        ))}
      </ul>
    </details>
  );
};

type Props = {
  readonly blocks: readonly PudBlock[];
  /** Closes the picker. */
  readonly onPick?: (() => void) | undefined;
  readonly pickedId?: string | undefined;
  readonly place: Place;
};

/** The courses with a formula in the blocks of the study plan; research seminars folded at the end of theirs. */
export const CourseDirectory = ({ blocks, onPick, pickedId, place }: Props) => (
  <div className={place === "page" ? "space-y-10" : "space-y-4"}>
    {blocks.map((block) => (
      <section
        aria-labelledby={block.title === "" ? undefined : `${place}-courses-${block.id}`}
        key={block.id}
      >
        {block.title !== "" && (
          <h2
            className={
              place === "page"
                ? "mb-1 text-title3 font-bold tracking-tight text-ink"
                : "px-3 pb-1 text-footnote font-semibold text-muted"
            }
            id={`${place}-courses-${block.id}`}
          >
            {block.title}
          </h2>
        )}
        <ul className={place === "page" ? "grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3" : ""}>
          {block.rows.map((row) =>
            row.kind === "course" ? (
              <li key={row.entry.id}>
                <Course entry={row.entry} onPick={onPick} pickedId={pickedId} place={place} />
              </li>
            ) : (
              <li className="col-span-full" key="nis">
                <Seminars
                  onPick={onPick}
                  pickedId={pickedId}
                  place={place}
                  seminars={row.entries}
                />
              </li>
            ),
          )}
        </ul>
      </section>
    ))}
  </div>
);
