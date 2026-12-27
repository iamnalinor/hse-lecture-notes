import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { curriculumQuery } from "#web/api/queries.ts";
import { pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { MenuDialog, useMenuDialog } from "#web/shared/ui/menu-dialog.tsx";

import { CourseDirectory } from "./course-directory.tsx";

type Props = {
  readonly courses: readonly PudIndexEntry[];
  /** Another course has been picked since the page opened: its title fades in. */
  readonly isSwitched: boolean;
  readonly picked: Pick<PudIndexEntry, "id" | "title">;
};

/**
The course is the title of the calculator: a tap on it opens the other courses.
*/
export const CoursePicker = ({ courses, isSwitched, picked }: Props) => {
  // Without the study plan the courses are listed in one block.
  const { data: curriculum } = useQuery({ ...curriculumQuery, throwOnError: false });
  const { buttonRef, dialogRef, isOpen, onClosed, open, pick, place } = useMenuDialog(
    "title",
    '[aria-current="page"]',
  );
  // Once opened the list stays: without it the dialog would collapse while it fades out.
  const [hasList, setHasList] = useState(false);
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
          onClick={() => {
            setHasList(true);
            open();
          }}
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
      <MenuDialog
        dialogRef={dialogRef}
        id={dialogId}
        label="Курсы"
        onClosed={onClosed}
        place={place}
      >
        {hasList && (
          <CourseDirectory
            blocks={pudBlocks(courses, curriculum)}
            onPick={pick}
            pickedId={picked.id}
            place="menu"
          />
        )}
      </MenuDialog>
    </>
  );
};
