import { useEffect, useId, useRef, useState } from "react";

import type { TocItem } from "#web/domain/schemas.ts";

import { TexText } from "#web/shared/reader/tex-text.tsx";
import { OverflowFade } from "#web/shared/ui/overflow-fade.tsx";

import { MenuIcon } from "../icons.tsx";
import { useReadingProgress } from "../use-reading-progress.ts";
import { tocItems, TocList, useIsWideToc } from "./document.tsx";
import { useActiveSection } from "./use-active-section.ts";

type Props = {
  readonly caption?: string | undefined;
  readonly hasProgress?: boolean;
  readonly minutes?: number | undefined;
  readonly toc: readonly TocItem[];
};

/**
On a phone a long document has no side column: a floating pill at the bottom names the section being
read and how far along the reader is, and opens the table of contents as a sheet. Hidden while the
back bar after a reference jump is shown (`app.css`): both live at the bottom edge. Both layouts are mounted during hydration. Only the narrow layout tracks the active section here.
*/
export const TocSheet = ({ caption, hasProgress = false, minutes, toc }: Props) => {
  const isWide = useIsWideToc();
  return isWide === true ? null : (
    <Sheet
      caption={caption}
      hasProgress={hasProgress}
      minutes={minutes}
      toc={toc}
      trackSection={isWide === false}
    />
  );
};

type SheetProps = Props & { readonly trackSection: boolean };

const Sheet = (props: SheetProps) => {
  const { caption, hasProgress = false, minutes, toc, trackSection } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const sheetId = useId();
  const items = tocItems(toc);
  const active = useActiveSection(
    items.map((item) => item.id),
    trackSection,
  );
  const progress = useReadingProgress();

  // Opening the sheet puts focus on the section being read, not on the sheet itself.
  useEffect(() => {
    if (isOpen) {
      ref.current?.querySelector<HTMLElement>('[aria-current="location"]')?.focus();
    }
  }, [isOpen]);

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        data-toc-pill=""
      >
        <button
          aria-controls={sheetId}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className="pointer-events-auto flex min-h-11 max-w-full cursor-pointer items-center gap-2.5 rounded-full border border-rule bg-card px-4.5 text-footnote text-ink shadow-[0_6px_18px_-12px_rgba(0,0,0,0.4)]"
          onClick={() => {
            setIsOpen(true);
            ref.current?.showModal();
          }}
          type="button"
        >
          <span className="flex size-4 shrink-0">
            <MenuIcon size={16} />
          </span>
          <OverflowFade className="font-semibold">
            <TexText
              text={items.find((item) => item.id === active)?.text ?? caption ?? "Оглавление"}
            />
          </OverflowFade>
          <span className="shrink-0 text-muted tabular-nums">{Math.round(progress * 100)}%</span>
        </button>
      </div>
      {/* The padding is on the inner box: a click on the dialog element itself is the backdrop. */}
      <dialog
        aria-label="Оглавление"
        className="mx-0 mt-auto mb-0 max-h-[78vh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-xl border-t border-rule bg-card p-0 text-ink backdrop:bg-black/30 [&_li_a]:flex [&_li_a]:min-h-11 [&_li_a]:items-center [&_li_a]:py-2 [&_li_a]:text-subhead"
        data-toc-sheet=""
        id={sheetId}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            event.currentTarget.close();
          }
        }}
        onClose={() => {
          setIsOpen(false);
        }}
        ref={ref}
      >
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {isOpen && (
            <TocList
              active={active}
              caption={caption}
              hasProgress={hasProgress}
              minutes={minutes}
              onNavigate={() => ref.current?.close()}
              progress={progress}
              toc={toc}
            />
          )}
        </div>
      </dialog>
    </>
  );
};
