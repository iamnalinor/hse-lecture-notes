import { preloadMonaco } from "@iamnalinor/better-judge/ui/monaco-preload";

/** Called on the first sign that the reader is heading for the section: its chunks and the editor, not the runner. */
export const prefetchContests = async (): Promise<void> => {
  preloadMonaco();
  await Promise.all([import("./layout.tsx"), import("./header-slot.tsx"), import("./screens.ts")]);
};
