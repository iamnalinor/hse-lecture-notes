import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";

import { curriculumQuery } from "#web/api/queries.ts";
import { pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";

import { CourseDirectory } from "./course-directory.tsx";

type Props = {
  readonly courses: readonly PudIndexEntry[];
  /** Another course has been picked since the page opened: its title fades in. */
  readonly isSwitched: boolean;
  readonly picked: Pick<PudIndexEntry, "id" | "title">;
};

/** The menu's dialog: where it opens, whether it is open, and how it closes. */
const useMenu = () => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Read only by the menu of a wide screen: a phone turned while the list is open keeps its sheet in place.
  const [place, setPlace] = useState<CSSProperties & Record<`--${string}`, string>>({});
  const [isOpen, setIsOpen] = useState(false);
  // Once opened the list stays: without it the dialog would collapse while it fades out.
  const [hasList, setHasList] = useState(false);

  // Focus goes to the open course, as in a native list.
  useEffect(() => {
    if (isOpen) {
      dialogRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    }
  }, [isOpen]);

  const open = () => {
    const box = buttonRef.current?.getBoundingClientRect();
    if (box !== undefined) {
      setPlace({
        "--menu-left": `${String(box.left - 9)}px`,
        "--menu-top": `${String(box.bottom + 6)}px`,
      });
    }
    setIsOpen(true);
    setHasList(true);
    dialogRef.current?.removeAttribute("data-picked");
    dialogRef.current?.showModal();
  };
  const close = () => dialogRef.current?.close();
  // Read by the styles on the spot, before `close()` starts the exit: a pick closes the menu without a fade.
  const pick = () => {
    dialogRef.current?.setAttribute("data-picked", "");
    close();
  };
  const onClosed = () => {
    setIsOpen(false);
  };
  return { buttonRef, close, dialogRef, hasList, isOpen, onClosed, open, pick, place };
};

/**
The course is the title of the calculator: a tap on it opens the other courses. On a laptop they drop under the
title, on a phone they rise as a sheet from the bottom, within reach of the thumb.
*/
export const CoursePicker = ({ courses, isSwitched, picked }: Props) => {
  // Without the study plan the courses are listed in one block.
  const { data: curriculum } = useQuery({ ...curriculumQuery, throwOnError: false });
  const { buttonRef, close, dialogRef, hasList, isOpen, onClosed, open, pick, place } = useMenu();
  const dialogId = useId();
  return (
    <>
      <h1 className="flex min-w-0">
        <button
          aria-controls={dialogId}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label={`Курс: ${picked.title}`}
          className="group -mx-2 inline-flex max-w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-title1 font-bold tracking-tight text-ink transition-colors duration-150 hover:bg-wash aria-expanded:bg-wash"
          onClick={open}
          ref={buttonRef}
          type="button"
        >
          <span className="min-w-0" data-fade-in={isSwitched ? "" : undefined} key={picked.id}>
            {picked.title}
          </span>
          {/* The chevron does not flip: the button stays pressed while its list is open, as a native select. */}
          <span className="shrink-0 rotate-90 text-muted group-hover:text-ink group-aria-expanded:text-ink">
            <ChevronIcon size={22} />
          </span>
        </button>
      </h1>
      {/* The padding is on the inner box: a click on the dialog element itself is the backdrop. A scrollbar would push
          the rows off the middle. */}
      <dialog
        aria-label="Курсы"
        className="scrollbar-none overflow-y-auto overscroll-contain border border-rule bg-card p-0 text-ink shadow-[0_12px_32px_-16px_rgba(0,0,0,0.35)] max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[78dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-t-xl max-sm:border-x-0 max-sm:border-b-0 sm:top-(--menu-top) sm:left-(--menu-left) sm:m-0 sm:max-h-[calc(100dvh-13rem)] sm:w-96 sm:rounded-xl"
        data-sheet="menu"
        id={dialogId}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            close();
          }
        }}
        onClose={onClosed}
        ref={dialogRef}
        style={place}
      >
        <div className="px-2 pt-0.5 pb-[max(0.125rem,env(safe-area-inset-bottom))] max-sm:pt-2">
          {hasList && (
            <CourseDirectory
              blocks={pudBlocks(courses, curriculum)}
              onPick={pick}
              pickedId={picked.id}
              place="menu"
            />
          )}
        </div>
      </dialog>
    </>
  );
};
