/** The `>_` glyph of Better Judge: one path, the same as the package's `BrandMark`. */
export const BjGlyph = () => (
  <svg aria-hidden="true" className="size-full" viewBox="0 0 32 32">
    <path
      d="M8.5 11.2L14.2 16L8.5 20.8M16.5 21H23.5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={3}
    />
  </svg>
);

export const BjEntryMark = ({ isMorphTarget = false }: { readonly isMorphTarget?: boolean }) => (
  <span
    className="flex size-5 shrink-0 items-center justify-center rounded-[22%] bg-brand-mark text-white"
    data-morph={isMorphTarget ? "launch" : undefined}
  >
    <BjGlyph />
  </span>
);

/**
The mark of Better Judge in the header of the contests section. The host draws it,
so the header changes at once and a page of notes loads no module of the package.
*/
export const BjMark = () => (
  <span
    className="relative z-0 flex size-10 shrink-0 items-center justify-center rounded-[22%] bg-brand-mark text-white sm:size-7"
    data-morph="bj-mark"
  >
    <BjGlyph />
  </span>
);

/** «better judge»: `better` in the accent colour, as the owner's prototype defaults have it. */
export const BjWordmark = ({ className }: { readonly className: string }) => (
  <span className={className} data-morph="bj-word">
    <span className="text-thm">better</span>
    &nbsp;judge
  </span>
);

export const SiteMark = () => (
  <span
    className="relative z-2 flex size-10 shrink-0 items-center justify-center rounded-[22%] bg-brand text-white sm:size-7"
    data-logo-mark=""
    data-morph="logo"
  >
    {/* ∞, the glyph of HSE Sans 700 itself (U+221E), 18 of 32 units wide, centred. The same path as
        public/favicon.svg and the link previews (scripts/og-images.ts). */}
    <svg aria-hidden="true" className="size-full" viewBox="0 0 32 32">
      <path
        d="M20.16 21.14Q18.03 21.14 15.99 18.6Q13.97 21.14 11.84 21.14Q9.69 21.14 8.35 19.78Q7 18.42 7 15.99Q7 13.71 8.32 12.28Q9.64 10.86 11.84 10.86Q14.02 10.86 15.99 13.4Q17.96 10.86 20.16 10.86Q22.36 10.86 23.68 12.3Q25 13.73 25 15.99Q25 18.42 23.65 19.78Q22.31 21.14 20.16 21.14ZM20.16 13.86Q19.59 13.86 18.87 14.51Q18.16 15.16 17.72 16.01Q18.21 16.87 18.9 17.5Q19.59 18.14 20.16 18.14Q20.96 18.14 21.5 17.55Q22.05 16.97 22.05 15.99Q22.05 15 21.52 14.43Q20.99 13.86 20.16 13.86ZM11.84 18.14Q12.41 18.14 13.09 17.52Q13.76 16.89 14.25 15.99Q13.79 15.16 13.1 14.51Q12.41 13.86 11.84 13.86Q11.01 13.86 10.48 14.43Q9.95 15 9.95 15.99Q9.95 16.97 10.5 17.55Q11.04 18.14 11.84 18.14Z"
        fill="currentColor"
      />
    </svg>
  </span>
);
