import { Link, type LinkProps, useNavigate } from "react-router";

import { canAutoDownload, type ConnectionInfo, isDesktopDevice } from "#web/domain/connection.ts";
import { paths } from "#web/domain/paths.ts";

/**
Where background downloads are allowed, the first hover, focus or touch starts loading the section's
editor. On a metered or slow connection the editor waits until the reader actually enters the section.
`monaco-preload` is its own entry and only ever pulls the Monaco chunk, so the notes' entry chunk carries
none of it (the lazy-boundary spec holds the line). The dynamic import is what keeps it out of the entry chunk.
*/
const preloadContestEditor = async (): Promise<void> => {
  const { connection } = navigator as Navigator & { readonly connection?: ConnectionInfo };
  if (!canAutoDownload(connection, { isDesktop: isDesktopDevice() })) {
    return;
  }
  try {
    const monaco = await import("@iamnalinor/better-judge/ui/monaco-preload");
    monaco.preloadMonaco();
  } catch {
    // Best-effort preload: offline or transient fetch failures are retried when entering contests.
  }
};

/** Commit the contest loading screen with the address when leaving a notes page. */
export const ContestEntryLink = ({
  onFocus,
  onPointerEnter,
  onTouchStart,
  ...props
}: Omit<LinkProps, "onClick" | "target" | "to">) => {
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
      onFocus={(event) => {
        onFocus?.(event);
        void preloadContestEditor();
      }}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        void preloadContestEditor();
      }}
      onTouchStart={(event) => {
        onTouchStart?.(event);
        void preloadContestEditor();
      }}
      to={to}
    />
  );
};
