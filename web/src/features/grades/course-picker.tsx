import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import type { Curriculum } from "#web/domain/curriculum.ts";

import { curriculumQuery } from "#web/api/queries.ts";
import { failureDetail } from "#web/domain/failure.ts";
import { pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { ChevronIcon, RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { MenuDialog, useMenuDialog } from "#web/shared/ui/menu-dialog.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

import { CourseDirectory } from "./course-directory.tsx";

type Props = {
  readonly courses: readonly PudIndexEntry[] | undefined;
  readonly error: Error | null;
  readonly isLoading: boolean;
  /** Another course has been picked since the page opened: its title fades in. */
  readonly isSwitched: boolean;
  readonly onRetry: () => void;
  readonly picked: Pick<PudIndexEntry, "id" | "title">;
};

const contentStateOf = (
  courses: readonly PudIndexEntry[] | undefined,
  error: Error | null,
): string => {
  if (courses !== undefined) {
    return "ready";
  }
  return error === null ? "loading" : "error";
};

const MenuBody = ({
  courses,
  curriculum,
  error,
  isLoading,
  onPick,
  onRetry,
  pickedId,
}: {
  readonly courses: readonly PudIndexEntry[] | undefined;
  readonly curriculum: Curriculum | undefined;
  readonly error: Error | null;
  readonly isLoading: boolean;
  readonly onPick: () => void;
  readonly onRetry: () => void;
  readonly pickedId: string;
}) => {
  if (courses !== undefined) {
    return (
      <CourseDirectory
        blocks={pudBlocks(courses, curriculum)}
        onPick={onPick}
        pickedId={pickedId}
        place="menu"
      />
    );
  }
  if (error !== null) {
    return (
      <div className="space-y-3 p-3" role="alert">
        <div>
          <p className="text-subhead font-semibold text-ink">Не удалось загрузить список курсов</p>
          <p className="mt-0.5 text-footnote text-pretty wrap-anywhere text-muted">
            {failureDetail(error)}
          </p>
        </div>
        {/* `aria-disabled`, not `disabled`: the focus stays on the button if the retry fails again. */}
        <button
          aria-busy={isLoading}
          aria-disabled={isLoading}
          className={`${BUTTON_SECONDARY} aria-disabled:cursor-default aria-disabled:opacity-50`}
          onClick={isLoading ? undefined : onRetry}
          type="button"
        >
          {isLoading ? <Spinner /> : <RotateCwIcon size={16} />}
          Повторить
        </button>
      </div>
    );
  }
  return (
    <p className="flex items-center gap-2 px-3 py-2.5 text-subhead text-muted" role="status">
      <Spinner />
      Загружаем список курсов…
    </p>
  );
};

/** A retry without data clears the error of the query: the menu keeps showing the last one until the courses arrive. */
const useLastError = (error: Error | null): Error | null => {
  const [lastError, setLastError] = useState(error);
  if (error !== null && error !== lastError) {
    setLastError(error);
  }
  return error ?? lastError;
};

/**
The course is the title of the calculator: a tap on it opens the other courses.
*/
export const CoursePicker = ({ courses, error, isLoading, isSwitched, onRetry, picked }: Props) => {
  // Without the study plan the courses are listed in one block.
  const { data: curriculum } = useQuery({ ...curriculumQuery, throwOnError: false });
  const shownError = useLastError(error);
  const { buttonRef, dialogRef, isOpen, onClosed, open, pick } = useMenuDialog(
    "title",
    '[aria-current="page"], button',
    contentStateOf(courses, shownError),
  );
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
      <MenuDialog dialogRef={dialogRef} id={dialogId} label="Курсы" onClosed={onClosed}>
        <MenuBody
          courses={courses}
          curriculum={curriculum}
          error={shownError}
          isLoading={isLoading}
          onPick={pick}
          onRetry={onRetry}
          pickedId={picked.id}
        />
      </MenuDialog>
    </>
  );
};
