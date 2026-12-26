import { useSyncExternalStore } from "react";

import type { Student } from "#web/domain/grades.ts";

import { createListeners } from "#web/shared/listeners.ts";

import {
  CALCULATORS_KEY,
  forgetCalculators,
  giveCalculators,
  isChangedElsewhere,
  reloadCalculators,
} from "./kept.ts";
import { loadStudent, STUDENT_KEY, writeStudent } from "./student-record.ts";

const { emit, subscribe } = createListeners();

const store: { student: Student | undefined; isLoaded: boolean } = {
  isLoaded: false,
  student: undefined,
};

const read = (): Student | undefined => {
  if (!store.isLoaded) {
    store.student = loadStudent().student;
    store.isLoaded = true;
  }
  return store.student;
};

const remember = (student: Student | undefined): void => {
  store.student = student;
  store.isLoaded = true;
  emit();
};

/** `undefined` forgets the student. In private mode the student is known until the page is closed. */
export const saveStudent = (student: Student | undefined): void => {
  const isFirst = read() === undefined && student !== undefined;
  const owner = writeStudent(student);
  if (isFirst) {
    giveCalculators(owner);
  } else {
    forgetCalculators(owner);
  }
  remember(student);
};

// Changed in another tab. `null`: the whole storage was cleared.
globalThis.addEventListener("storage", ({ key }) => {
  if (key === null || key === STUDENT_KEY || key === CALCULATORS_KEY) {
    reloadCalculators();
  }
  if (key === null || key === STUDENT_KEY) {
    remember(loadStudent().student);
  }
});

// A page restored from the back-forward cache has slept through the changes made in other tabs.
globalThis.addEventListener("pageshow", ({ persisted }) => {
  if (!persisted || !isChangedElsewhere()) {
    return;
  }
  reloadCalculators();
  remember(loadStudent().student);
});

/** Whose marks this browser shows. The published page knows nobody. */
export const useStudent = (): Student | undefined =>
  useSyncExternalStore(subscribe, read, () => undefined);
