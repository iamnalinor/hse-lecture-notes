import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router";
import { z } from "zod";

import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { readSession, writeSession } from "#web/shared/ui/session-json.ts";

/**
The end-of-proof mark: an outlined square, as «□» in the PDF (`.qed` in prose.css). `inline` sits in the
proof's last paragraph and floats to the right end of its last line, as amsthm puts it; otherwise it gets a
line of its own at the right, after a list or a display formula.
*/
export const Qed = ({ inline }: { readonly inline: boolean }) => (
  <span aria-hidden="true" className={inline ? "qed" : "qed qed-block"} data-qed="" />
);

const FoldedSchema = z.array(z.string());

/**
Which proofs the reader folded, per history entry: Back finds the page, and so the scroll position, as it was. The
details stay uncontrolled so that the browser's search can open them.
*/
const useRememberedFold = (id: string) => {
  const { key } = useLocation();
  const storageKey = `folded-proofs:${key}`;
  const proofRef = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (proofRef.current !== null && readSession(storageKey, FoldedSchema)?.includes(id) === true) {
      proofRef.current.open = false;
    }
  }, [id, storageKey]);
  const remember = (isOpen: boolean): void => {
    const others = (readSession(storageKey, FoldedSchema) ?? []).filter((item) => item !== id);
    const folded = isOpen ? others : [...others, id];
    writeSession(storageKey, folded.length === 0 ? undefined : folded);
  };
  return { proofRef, remember };
};

type Props = {
  readonly children: ReactNode;
  /** Tells the proof from the others of the page and stays the same from one visit to the next. */
  readonly id: string;
  /** «Доказательство теоремы 5.3.» when the proof has a title; «Доказательство.» otherwise. */
  readonly label?: ReactNode;
};

/**
A long proof: open from the start, with a toggle that reads as a button (a chevron in a circle) to fold it
away. A short one needs neither and is printed as in the PDF (`proof` in transform.tsx).
*/
export const Proof = ({ children, id, label }: Props) => {
  const { proofRef, remember } = useRememberedFold(id);
  return (
    <details
      className="group mb-7"
      onToggle={(event) => {
        remember(event.currentTarget.open);
      }}
      open
      ref={proofRef}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
        <span className="italic">{label ?? "Доказательство."}</span>
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-full border border-rule text-muted transition-colors group-hover:border-ink/30 group-hover:text-ink"
          data-proof-toggle=""
        >
          <span className="transition-transform duration-200 group-open:rotate-90">
            <ChevronIcon size={14} />
          </span>
        </span>
      </summary>
      <div className="pt-1" data-proof-body="">
        {children}
      </div>
    </details>
  );
};
