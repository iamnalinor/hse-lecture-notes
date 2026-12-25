import type { ReactNode } from "react";

import { CheckIcon } from "./icons.tsx";

type Props = {
  readonly children: ReactNode;
  readonly isChecked: boolean;
  readonly onToggle: (isChecked: boolean) => void;
};

/** A checkbox with its label in one frame, as in Better Judge. */
export const Checkbox = ({ children, isChecked, onToggle }: Props) => (
  <label
    className={`flex h-9 cursor-pointer items-center gap-2.5 rounded-lg border pr-3.5 pl-2.5 text-subhead font-semibold whitespace-nowrap text-ink transition-colors duration-200 select-none ${isChecked ? "border-muted/40 bg-wash" : "border-rule bg-card hover:bg-wash"}`}
  >
    <input
      checked={isChecked}
      className="peer sr-only"
      onChange={(event) => {
        onToggle(event.target.checked);
      }}
      type="checkbox"
    />
    <span
      aria-hidden="true"
      className={`flex size-4.5 flex-none items-center justify-center rounded-[5px] border transition-colors duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-def ${isChecked ? "border-ink bg-ink text-paper" : "border-muted/60 bg-card text-transparent"}`}
    >
      <CheckIcon size={15} />
    </span>
    {children}
  </label>
);
