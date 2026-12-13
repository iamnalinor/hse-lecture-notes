import { Link, type LinkProps, useNavigate } from "react-router";

import { paths } from "#web/domain/paths.ts";

/**
The first hover, focus or touch starts loading the section's editor: `monaco-preload` is its own entry and
only ever pulls the Monaco chunk, so the notes' entry chunk carries none of it (the lazy-boundary spec holds
the line). The dynamic import is what keeps it out of the entry chunk.
*/
const preloadContestEditor = async (): Promise<void> => {
  const monaco = await import("@iamnalinor/better-judge/ui/monaco-preload");
  monaco.preloadMonaco();
};

/** Commit the contest loading screen with the address when leaving a notes page. */
export const ContestEntryLink = (props: Omit<LinkProps, "onClick" | "target" | "to">) => {
  const navigate = useNavigate();
  const to = paths.contests();
  return (
    <Link
      {...props}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        void navigate(to, { flushSync: true });
      }}
      onFocus={() => {
        void preloadContestEditor();
      }}
      onPointerEnter={() => {
        void preloadContestEditor();
      }}
      onTouchStart={() => {
        void preloadContestEditor();
      }}
      to={to}
    />
  );
};
