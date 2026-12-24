import { useEffect, useRef, useSyncExternalStore } from "react";
import { Link } from "react-router";

import type { TocItem } from "#web/domain/schemas.ts";

import { TexText } from "#web/shared/reader/tex-text.tsx";

import { useReadingProgress } from "../use-reading-progress.ts";
import { useActiveSection } from "./use-active-section.ts";

type Props = {
  readonly caption?: string | undefined;
  /** Show the «Прочитано N%» progress bar even without a reading-time estimate. */
  readonly hasProgress?: boolean;
  /** Rough reading time of the whole document; shows «осталось примерно N мин» beside the percentage. */
  readonly minutes?: number | undefined;
  /** Called after a tap on an item: the folded phone version closes itself. */
  readonly onNavigate?: () => void;
  readonly toc: readonly TocItem[];
};

const MAX_LEVEL = 2;

/** Sections and subsections: deeper headings stay out of the table of contents. */
export const tocItems = (toc: readonly TocItem[]): readonly TocItem[] =>
  toc.filter((item) => item.level <= MAX_LEVEL);

/** From this width the table of contents is a sticky side column; below it, a sheet (`TocSheet`). */
const readerWidth = (): number =>
  document.querySelector("#root")?.getBoundingClientRect().width ?? window.innerWidth;
const observeWidth = (listener: () => void) => {
  const root = document.querySelector("#root");
  let frame = 0;
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          globalThis.cancelAnimationFrame(frame);
          frame = globalThis.requestAnimationFrame(listener);
        });
  if (root !== null) {
    observer?.observe(root);
  }
  window.addEventListener("resize", listener);
  return () => {
    globalThis.cancelAnimationFrame(frame);
    observer?.disconnect();
    window.removeEventListener("resize", listener);
  };
};
export const useIsWideToc = () =>
  useSyncExternalStore(
    observeWidth,
    () => readerWidth() >= 1100,
    (): boolean | null => null,
  );

type State = {
  /** Id of the section being read (`useActiveSection`). */
  readonly active: string | undefined;
  /** Scroll position of the page, 0…1. */
  readonly progress: number;
};

/**
The side column: tracks the section being read itself. Only the layout matching the reader width enables
`useActiveSection` — the first one to see a jump pins its target, the others would miss it — so the
phone sheet renders `TocList` with its own state instead of mounting a second `DocToc`.
*/
export const DocToc = (props: Props) => {
  const isWide = useIsWideToc();
  return isWide === false ? null : <SideContents {...props} trackSection={isWide === true} />;
};

const SideContents = ({ trackSection, ...props }: Props & { readonly trackSection: boolean }) => {
  const active = useActiveSection(
    tocItems(props.toc).map((item) => item.id),
    trackSection,
  );
  const progress = useReadingProgress();
  return <TocList {...props} active={active} progress={progress} />;
};

export const TocList = ({
  active,
  caption,
  hasProgress = false,
  minutes,
  onNavigate,
  progress,
  toc,
}: Props & State) => {
  const items = tocItems(toc);
  const percent = Math.round(progress * 100);
  const ref = useRef<HTMLElement>(null);

  // A long list (a test prep) scrolls in its column or sheet: keep the active item in view.
  useEffect(() => {
    const item = ref.current?.querySelector('[aria-current="location"]');
    const scroller = ref.current?.closest(".ai-toc, dialog");
    if (item === undefined || item === null || scroller === undefined || scroller === null) {
      return;
    }
    const row = item.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    if (row.top < view.top) {
      scroller.scrollTop += row.top - view.top;
    } else if (row.bottom > view.bottom) {
      scroller.scrollTop += row.bottom - view.bottom;
    }
  }, [active]);

  return (
    <nav aria-label="Оглавление" ref={ref}>
      {caption !== undefined && (
        <div className="mb-3 text-footnote font-semibold text-ink">{caption}</div>
      )}
      <ol className="m-0 list-none p-0 text-footnote/snug">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              aria-current={item.id === active ? "location" : undefined}
              className={`block border-l-2 border-rule py-1.5 text-muted no-underline aria-[current=location]:border-def aria-[current=location]:font-semibold aria-[current=location]:text-ink ${item.level === 1 ? "pl-3" : "pl-6 text-footnote"}`}
              onClick={onNavigate}
              to={{ hash: `#${item.id}` }}
            >
              <TexText text={item.text} />
            </Link>
          </li>
        ))}
      </ol>
      {(hasProgress || minutes !== undefined) && (
        <>
          <div className="my-4.5 h-px bg-rule" />
          <div className="text-footnote text-muted">
            Прочитано {percent}%
            {minutes !== undefined &&
              percent < 100 &&
              `, осталось примерно ${String(Math.max(1, Math.ceil(minutes * (1 - progress))))}\u{A0}мин`}
            <div className="mt-2 h-0.75 overflow-hidden rounded-xs bg-rule">
              <div className="h-full bg-def" style={{ width: `${String(percent)}%` }} />
            </div>
          </div>
        </>
      )}
    </nav>
  );
};
