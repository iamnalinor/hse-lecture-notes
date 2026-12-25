import { useSyncExternalStore } from "react";

import type { Student } from "#web/domain/grades.ts";

import { createListeners } from "#web/shared/listeners.ts";

import { forgetCalculators } from "./kept.ts";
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

/** The calculator forgets the marks of the previous student. */
const change = (student: Student | undefined, owner: string | undefined): void => {
  forgetCalculators(owner);
  store.student = student;
  store.isLoaded = true;
  emit();
};

/** `undefined` forgets the student. In private mode the student is known until the page is closed. */
export const saveStudent = (student: Student | undefined): void => {
  change(student, writeStudent(student));
};

// Changed or forgotten in another tab.
globalThis.addEventListener("storage", (event) => {
  if (!(event.key === null || event.key === STUDENT_KEY)) {
    return;
  }

  const { owner, student } = loadStudent();
  change(student, owner);
});

/** Whose marks this browser shows. The published page knows nobody. */
export const useStudent = (): Student | undefined =>
  useSyncExternalStore(subscribe, read, () => undefined);
