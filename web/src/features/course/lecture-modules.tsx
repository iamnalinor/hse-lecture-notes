import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router";

import type { LectureEntry } from "#web/domain/schemas.ts";

import { curriculumQuery } from "#web/api/queries.ts";
import { groupByModule, type ModuleLectures, plannedLectures } from "#web/domain/curriculum.ts";
import { dayMonth } from "#web/domain/dates.ts";
import { plural } from "#web/domain/text.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { loadOpen, saveOpen } from "#web/shared/ui/remembered-open.ts";

import { LectureTable } from "./lecture-table.tsx";

type Props = {
  readonly course: string;
  /** Week id of the newest lecture that already took place. */
  readonly current: string | undefined;
  readonly lectures: readonly LectureEntry[];
  readonly today: string;
};

/** The lectures folded by module, the module of today open; one plain list while the study plan is unavailable. */
export const LectureModules = ({ course, current, lectures, today }: Props) => {
  const { data: curriculum } = useQuery(curriculumQuery);
  const groups = curriculum === undefined ? [] : groupByModule(lectures, curriculum, today);
  const openModule = groups.find((group) => group.isOpen)?.module;
  const { key: locationKey } = useLocation();
  // The module is a part of the key: a page opened by its address has no history key of its own, and in the
  // next module it must not start with what was open in the previous one.
  const storageKey = `lecture-modules:${course}:${String(openModule)}:${locationKey}`;
  const listRef = useRef<HTMLDivElement>(null);

  // The details stay uncontrolled so that browser search can open them. What the reader opened is kept
  // per history entry: Back from a lecture finds the list, and so the scroll position, as it was.
  useLayoutEffect(() => {
    const items = detailsOf(listRef.current);
    // Changed in the prerendered page before hydration: newer than anything saved, and its `toggle` is gone.
    if (!isDefault(items, openModule)) {
      saveOpen(storageKey, openModules(items));
      return;
    }
    const saved = loadOpen(storageKey);
    if (saved === undefined) {
      return;
    }
    for (const item of items) {
      item.open = saved.has(moduleOf(item));
    }
  }, [openModule, storageKey]);

  if (groups.length === 0) {
    return <LectureTable course={course} current={current} lectures={lectures} />;
  }

  // `toggle` also fires when the list appears with a module already open: that is not the reader's choice.
  const rememberOpen = () => {
    const items = detailsOf(listRef.current);
    if (!isDefault(items, openModule) || loadOpen(storageKey) !== undefined) {
      saveOpen(storageKey, openModules(items));
    }
  };

  return (
    <div className="divide-y divide-ink/25 border-y border-ink/25" ref={listRef}>
      {groups.map((group) => (
        <details
          className="group/module open:pb-2"
          data-module={group.module}
          key={group.module}
          onToggle={rememberOpen}
          open={group.isOpen}
        >
          <ModuleSummary
            group={group}
            planned={
              curriculum === undefined
                ? undefined
                : plannedLectures(curriculum, course, group.module)
            }
          />
          <LectureTable course={course} current={current} lectures={group.lectures} />
        </details>
      ))}
    </div>
  );
};

const detailsOf = (list: HTMLElement | null): readonly HTMLDetailsElement[] =>
  list === null ? [] : [...list.querySelectorAll<HTMLDetailsElement>(":scope > details")];

const moduleOf = (item: HTMLDetailsElement): string => item.dataset["module"] ?? "";

const openModules = (items: readonly HTMLDetailsElement[]): readonly string[] =>
  items.filter((item) => item.open).map((item) => moduleOf(item));

/** Only the module of today is open, as the page is first shown. */
const isDefault = (items: readonly HTMLDetailsElement[], openModule: number | undefined): boolean =>
  items.every((item) => item.open === (moduleOf(item) === String(openModule)));

type SummaryProps = {
  readonly group: ModuleLectures<LectureEntry>;
  readonly planned: number | undefined;
};

/** The current module shows how far it has come, the others (and one not planned yet) their dates. */
function ModuleSummary({ group, planned }: SummaryProps) {
  const total = group.isCurrent ? planned : undefined;
  return (
    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-x-3 px-2 py-3 hover:bg-wash/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:px-3 [&::-webkit-details-marker]:hidden">
      <div className="min-w-0 flex-1">
        <h3 className="text-body font-semibold">Модуль {group.module}</h3>
        <p className={`text-footnote tabular-nums ${group.isCurrent ? "text-ink" : "text-muted"}`}>
          {total === undefined
            ? `${dayMonth(group.from)} – ${dayMonth(group.studyTo)}`
            : `Прошло ${String(group.past)} из ${lecturesOf(total)}`}
        </p>
      </div>
      {total !== undefined && <ProgressScale past={group.past} planned={total} />}
      <span className="shrink-0 text-muted transition-transform duration-200 ease-out group-open/module:rotate-90 motion-reduce:transition-none">
        <ChevronIcon size={16} />
      </span>
    </summary>
  );
}

/** A bar cut into the lectures of the module; the text next to it says the same. */
function ProgressScale({ past, planned }: { readonly past: number; readonly planned: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex w-21 shrink-0 gap-0.5 overflow-hidden rounded-full sm:w-33"
      data-testid="module-progress"
    >
      {Array.from({ length: planned }, (_, index) => (
        <span className={`h-1 flex-1 ${index < past ? "bg-def" : "bg-def/22"}`} key={index} />
      ))}
    </div>
  );
}

/** Genitive after «из»: «1 лекции», «7 лекций» */
const lecturesOf = (count: number): string =>
  `${String(count)} ${plural(count, ["лекции", "лекций", "лекций"])}`;
