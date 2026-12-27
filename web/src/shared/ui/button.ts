/* The signal fill is reserved for upcoming assessments. A busy button turns gray (Д76). */
const BASE =
  "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-3.5 text-subhead sm:min-h-10 sm:px-4 font-semibold no-underline transition-colors duration-150 ease-out disabled:cursor-default disabled:opacity-50 aria-busy:cursor-default aria-busy:bg-rule aria-busy:text-muted aria-busy:opacity-100";

export const BUTTON_PRIMARY = `${BASE} bg-ink text-paper hover:bg-ink/85`;

export const BUTTON_SECONDARY = `${BASE} border border-rule bg-card text-ink hover:bg-wash`;

export const BUTTON_SIGNAL = `${BASE} bg-org-fill text-on-org-fill hover:bg-org-fill-hover`;

/** A quiet action in a line of text. The line is 21px high: the target is 12px larger on every side. */
export const LINK_BUTTON =
  "hit-44 relative after:-inset-3 cursor-pointer text-subhead text-muted underline decoration-rule underline-offset-4 hover:text-ink";
