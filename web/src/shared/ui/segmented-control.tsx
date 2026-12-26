import { useId } from "react";

type Props = {
  readonly label: string;
  readonly onPick: (at: number) => void;
  readonly options: readonly string[];
  readonly picked: number;
};

/** One of a few views, as in iOS: a thumb slides under the picked option. */
export const SegmentedControl = ({ label, onPick, options, picked }: Props) => {
  const groupId = useId();
  return (
    <div
      aria-label={label}
      className="relative grid auto-cols-fr grid-flow-col rounded-lg bg-rule/70 p-0.5"
      role="radiogroup"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0.5 left-0.5 rounded-md bg-card shadow-sm ring-1 ring-ink/5 transition-transform duration-250 ease-out motion-reduce:transition-none dark:bg-muted/30"
        style={{
          transform: `translateX(${String(picked * 100)}%)`,
          width: `calc((100% - 4px) / ${String(options.length)})`,
        }}
      />
      {options.map((option, at) => (
        <label
          className={`relative flex h-8 cursor-pointer items-center justify-center rounded-md px-3 text-subhead font-semibold whitespace-nowrap transition-colors duration-200 select-none has-focus-visible:outline-2 has-focus-visible:outline-def max-[22rem]:px-1 max-[22rem]:text-footnote ${at === picked ? "text-ink" : "text-muted hover:text-ink"}`}
          key={option}
        >
          <input
            checked={at === picked}
            className="sr-only"
            name={groupId}
            onChange={() => {
              onPick(at);
            }}
            type="radio"
          />
          {option}
        </label>
      ))}
    </div>
  );
};
