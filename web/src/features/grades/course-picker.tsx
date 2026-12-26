import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";

import { curriculumQuery } from "#web/api/queries.ts";
import { type PudBlock, pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";

import { CourseDirectory } from "./course-directory.tsx";

type Props = {
  readonly courses: readonly PudIndexEntry[];
  readonly picked: Pick<PudIndexEntry, "id" | "title">;
};

/** Until the study plan is there, the courses in one list. */
const flat = (courses: readonly PudIndexEntry[]): readonly PudBlock[] => [
  {
    id: "all",
    rows: [
      ...courses
        .filter((entry) => entry.group !== "nis")
        .map((entry) => ({ entry, kind: "course" as const })),
      { entries: courses.filter((entry) => entry.group === "nis"), kind: "seminars" },
    ],
    title: "",
  },
];

const WIDE = "(min-width: 640px)";

/**
The course is the title of the calculator: a tap on it opens the other courses. On a laptop they drop under the
title, on a phone they rise as a sheet from the bottom, within reach of the thumb.
*/
export const CoursePicker = ({ courses, picked }: Props) => {
  // Without the study plan the courses are listed in one block.
  const { data: curriculum } = useQuery({ ...curriculumQuery, throwOnError: false });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const dialogId = useId();

  // Focus goes to the open course, as in a native list.
  useEffect(() => {
    if (isOpen) {
      dialogRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    }
  }, [isOpen]);

  const close = () => dialogRef.current?.close();
  return (
    <>
      <h1 className="flex min-w-0">
        <button
          aria-controls={dialogId}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label={`Курс: ${picked.title}`}
          className="group -mx-2 inline-flex max-w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-title1 font-bold tracking-tight text-ink transition-colors duration-150 hover:bg-wash"
          onClick={() => {
            const box = buttonRef.current?.getBoundingClientRect();
            setPlace(
              box !== undefined &&
                typeof globalThis.matchMedia === "function" &&
                matchMedia(WIDE).matches
                ? { left: box.left, margin: 0, top: box.bottom + 6 }
                : undefined,
            );
            setIsOpen(true);
            dialogRef.current?.showModal();
          }}
          ref={buttonRef}
          type="button"
        >
          <span className="min-w-0">{picked.title}</span>
          <span className="shrink-0 rotate-90 text-muted transition-transform duration-200 group-hover:text-ink group-aria-expanded:-rotate-90 motion-reduce:transition-none">
            <ChevronIcon size={22} />
          </span>
        </button>
      </h1>
      {/* The padding is on the inner box: a click on the dialog element itself is the backdrop. */}
      <dialog
        aria-label="Курсы"
        className="overflow-y-auto overscroll-contain border border-rule bg-card p-0 text-ink shadow-[0_12px_32px_-16px_rgba(0,0,0,0.35)] backdrop:bg-black/25 max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[78dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-t-xl max-sm:border-x-0 max-sm:border-b-0 sm:max-h-[min(36rem,calc(100dvh-8rem))] sm:w-96 sm:rounded-xl sm:backdrop:bg-black/5"
        id={dialogId}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            close();
          }
        }}
        onClose={() => {
          setIsOpen(false);
        }}
        ref={dialogRef}
        style={place}
      >
        <div className="p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:pt-4">
          {isOpen && (
            <CourseDirectory
              blocks={curriculum === undefined ? flat(courses) : pudBlocks(courses, curriculum)}
              onPick={close}
              pickedId={picked.id}
              place="menu"
            />
          )}
        </div>
      </dialog>
    </>
  );
};
