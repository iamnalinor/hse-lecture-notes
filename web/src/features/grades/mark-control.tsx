import { type CSSProperties, useState } from "react";

import { parseMark, typeMark } from "#web/domain/pud-calculator.ts";
import { formatFieldMark, formatMark } from "#web/domain/pud-grading.ts";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

const TRACK =
  "order-last col-span-full h-6 pointer-coarse:-mt-1 pointer-coarse:-mb-2 pointer-coarse:h-11 w-full rounded-full sm:order-none sm:col-span-1 cursor-pointer touch-pan-y appearance-none bg-linear-to-r from-def from-(length:--fill) to-rule to-(length:--fill) bg-size-[100%_4px] bg-center bg-no-repeat";
const WEBKIT_THUMB =
  "[&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[1.5px] [&::-webkit-slider-thumb]:border-(--thumb) [&::-webkit-slider-thumb]:bg-card [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-150 active:[&::-webkit-slider-thumb]:scale-115";
const MOZ_THUMB =
  "[&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[1.5px] [&::-moz-range-thumb]:border-(--thumb) [&::-moz-range-thumb]:bg-card";

type Props = {
  /** The syllabus rounds this mark, so only whole ones can be set. */
  readonly isWhole: boolean;
  readonly label: string;
  readonly mark: number | undefined;
  readonly max: number;
  readonly onSet: (mark: number | undefined) => void;
};

/** `8` rather than `8,0` where a fraction cannot be set. */
const shownMark = (mark: number, isWhole: boolean): string =>
  isWhole ? String(mark) : formatFieldMark(mark);

const Slider = ({ isWhole, label, mark, max, onSet }: Props) => {
  const style: CSSProperties & Record<`--${string}`, string> = {
    // The middle of the thumb travels a thumb less than the track.
    "--fill": `calc(10px + (100% - 20px) * ${String((mark ?? 0) / max)})`,
    "--thumb": mark === undefined ? "var(--faint)" : "var(--def)",
  };
  return (
    <input
      aria-label={label}
      aria-valuetext={mark === undefined ? "нет оценки" : shownMark(mark, isWhole)}
      className={`${TRACK} ${WEBKIT_THUMB} ${MOZ_THUMB}`}
      max={max}
      min={0}
      onChange={(event) => {
        onSet(event.target.valueAsNumber);
      }}
      // A tap at the very start leaves the value at 0 and changes nothing: this is how a zero is set.
      onClick={(event) => {
        onSet(event.currentTarget.valueAsNumber);
      }}
      step={isWhole ? 1 : 0.1}
      style={style}
      type="range"
      value={mark ?? 0}
    />
  );
};

/**
One mark, set by a slider in tenths or typed beside it, up to hundredths; a whole one where the syllabus rounds it. No mark is not a zero: it is grey, and an
emptied field takes the mark back. The field takes nothing but marks up to the maximum and puts the comma itself.
*/
export const MarkControl = ({ isWhole, label, mark, max, onSet }: Props) => {
  // The published page shows the controls before its script runs: a mark set then would not be counted.
  const isReady = useBrowserValue(() => true, false);
  // Kept only while it is typed: `7,` must not turn into `7,0` under the cursor. A mark changed elsewhere is not it.
  const [draft, setDraft] = useState<string>();
  const isTyped = draft !== undefined && parseMark(draft) === mark;
  const settled = mark === undefined ? "" : shownMark(mark, isWhole);
  return (
    <fieldset className="contents" disabled={!isReady}>
      <Slider
        isWhole={isWhole}
        label={label}
        mark={mark}
        max={max}
        onSet={(next) => {
          setDraft(undefined);
          onSet(next);
        }}
      />
      <input
        aria-label={label}
        autoComplete="off"
        className="h-8 w-full rounded-md border border-rule bg-card text-center text-body font-semibold text-ink tabular-nums transition-colors duration-200 placeholder:text-faint hover:border-muted/60 pointer-coarse:h-11"
        inputMode={isWhole ? "numeric" : "decimal"}
        onBlur={() => {
          setDraft(undefined);
        }}
        onChange={(event) => {
          const typed = typeMark(event.target.value, max, isWhole);
          if (typed === undefined) {
            return;
          }
          setDraft(typed);
          onSet(parseMark(typed));
        }}
        // A new mark replaces the old one: it already has all its digits.
        onFocus={(event) => {
          event.target.select();
        }}
        placeholder={isWhole ? "0" : formatMark(0)}
        type="text"
        value={isTyped ? draft : settled}
      />
    </fieldset>
  );
};
