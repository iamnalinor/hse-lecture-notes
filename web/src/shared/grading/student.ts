import { useSyncExternalStore } from "react";

import { type Student, StudentSchema } from "#web/domain/grades.ts";
import { createListeners } from "#web/shared/listeners.ts";

import { followStudent, forgetCalculators } from "./kept.ts";

const KEY = "hse_grades_student";

const { emit, subscribe } = createListeners();

const load = (): Student | undefined => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? undefined : StudentSchema.parse(JSON.parse(raw));
  } catch {
    // Private mode or a broken value: the student is asked again.
    return undefined;
  }
};

const store: { student: Student | undefined; isLoaded: boolean } = {
  isLoaded: false,
  student: undefined,
};

const read = (): Student | undefined => {
  if (!store.isLoaded) {
    store.student = load();
    store.isLoaded = true;
  }
  return store.student;
};

/** `undefined` forgets the student. The calculator forgets the marks of the previous one. */
export const saveStudent = (student: Student | undefined): void => {
  forgetCalculators();
  store.student = student;
  store.isLoaded = true;
  try {
    if (student === undefined) {
      localStorage.removeItem(KEY);
    } else {
      localStorage.setItem(KEY, JSON.stringify(student));
    }
  } catch {
    // Private mode: the student is known until the page is closed.
  }
  emit();
};

// Changed or forgotten in another tab.
globalThis.addEventListener("storage", (event) => {
  if (!(event.key === null || event.key === KEY)) {
    return;
  }

  followStudent();
  store.student = load();
  store.isLoaded = true;
  emit();
});

/** Whose marks this browser shows. The published page knows nobody. */
export const useStudent = (): Student | undefined =>
  useSyncExternalStore(subscribe, read, () => undefined);
