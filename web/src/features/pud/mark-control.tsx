import { type CSSProperties, useState } from "react";

import { parseMark } from "#web/domain/pud-calculator.ts";
import { formatMark } from "#web/domain/pud-grading.ts";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

const TRACK =
  "order-last col-span-full h-6 w-full rounded-full sm:order-none sm:col-span-1 cursor-pointer touch-pan-y appearance-none bg-linear-to-r from-def from-(length:--fill) to-rule to-(length:--fill) bg-size-[100%_4px] bg-center bg-no-repeat";
const WEBKIT_THUMB =
  "[&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-(--thumb) [&::-webkit-slider-thumb]:bg-card [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-150 active:[&::-webkit-slider-thumb]:scale-115";
const MOZ_THUMB =
  "[&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-(--thumb) [&::-moz-range-thumb]:bg-card";

/** What can be on the way to a mark: `7`, `7,`, `7,5`. */
const TYPED = /^\d{0,2}(?:[.,]|[.,]\d)?$/u;

type Props = {
  readonly label: string;
  readonly mark: number | undefined;
  readonly max: number;
  readonly onSet: (mark: number | undefined) => void;
};

const Slider = ({ label, mark, max, onSet }: Props) => {
  const style: CSSProperties & Record<`--${string}`, string> = {
    // The middle of the thumb travels a thumb less than the track.
    "--fill": `calc(10px + (100% - 20px) * ${String((mark ?? 0) / max)})`,
    "--thumb": mark === undefined ? "var(--faint)" : "var(--def)",
  };
  return (
    <input
      aria-label={label}
      aria-valuetext={mark === undefined ? "нет оценки" : formatMark(mark)}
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
      step={0.1}
      style={style}
      type="range"
      value={mark ?? 0}
    />
  );
};

/**
One mark, set by a slider or typed beside it, in tenths. No mark is not a zero: it is grey, and an emptied field takes
the mark back. A typed mark over the maximum is red and does not count.
*/
export const MarkControl = ({ label, mark, max, onSet }: Props) => {
  // The published page shows the controls before its script runs: a mark set then would not be counted.
  const isReady = useBrowserValue(() => true, false);
  // Kept only while it is typed: `7,` must not turn into `7,0` under the cursor.
  const [draft, setDraft] = useState<string>();
  const isWrong = mark === undefined && draft !== undefined && /\d/u.test(draft);
  return (
    <fieldset className="contents" disabled={!isReady}>
      <Slider
        label={label}
        mark={mark}
        max={max}
        onSet={(next) => {
          setDraft(undefined);
          onSet(next);
        }}
      />
      <input
        aria-invalid={isWrong}
        aria-label={label}
        autoComplete="off"
        className={`h-8 w-full rounded-md border bg-card text-center text-body font-semibold tabular-nums transition-colors duration-200 placeholder:text-faint ${isWrong ? "border-red text-red-deep" : "border-rule text-ink hover:border-muted/60"}`}
        inputMode="decimal"
        onBlur={() => {
          if (!isWrong) {
            setDraft(undefined);
          }
        }}
        onChange={(event) => {
          const typed = event.target.value.trim();
          if (!TYPED.test(typed)) {
            return;
          }
          setDraft(typed);
          onSet(parseMark(typed, max));
        }}
        placeholder={formatMark(0)}
        title={isWrong ? `Не больше ${formatMark(max)}` : undefined}
        type="text"
        value={draft ?? (mark === undefined ? "" : formatMark(mark))}
      />
    </fieldset>
  );
};
