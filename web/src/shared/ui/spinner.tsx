const SIZE = { 14: "size-3.5", 16: "size-4" } as const;

/** In place of an icon the ring takes its size: the label does not move (Д76). */
export const Spinner = ({ size = 14 }: { readonly size?: keyof typeof SIZE }) => (
  <span
    aria-hidden="true"
    className={`inline-block ${SIZE[size]} shrink-0 rounded-full border border-current border-r-transparent motion-safe:animate-spin`}
  />
);
