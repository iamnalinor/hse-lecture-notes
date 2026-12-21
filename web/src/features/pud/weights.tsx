import { dayMonth } from "#web/domain/dates.ts";
import { formatWeight, type PudElement, type PudStage, totalWeight } from "#web/domain/pud.ts";
import { barBackground, barBorder } from "#web/shared/ui/category-color.ts";

import { blockingLabel } from "./parts.tsx";

type Item = Omit<PudElement, "parts">;

type Placed = { readonly isPart: boolean; readonly item: Item; readonly start: number };

/** Every element starts where the previous one ended, its parts divide its own stretch: together they climb to 100 %. */
const placed = (elements: readonly PudElement[]): readonly Placed[] => {
  let start = 0;
  return elements.flatMap((element) => {
    const from = start;
    start += element.weight;
    let partStart = from;
    return [
      { isPart: false, item: element, start: from },
      ...element.parts.map((part) => {
        const row = { isPart: true, item: part, start: partStart };
        partStart += part.weight;
        return row;
      }),
    ];
  });
};

const Details = ({ item }: { readonly item: Item }) => {
  const blocking = blockingLabel(item);
  const when = item.date === undefined ? item.when : dayMonth(item.date);
  return (
    <>
      {when !== undefined && (
        <span
          className={`block text-footnote ${item.date === undefined ? "text-muted" : "font-semibold text-ink"}`}
        >
          {when}
        </span>
      )}
      {blocking !== undefined && (
        <span className="block text-footnote text-red-deep">{blocking}</span>
      )}
    </>
  );
};

const percent = (share: number): string => `${String(share * 100)}%`;

const Row = ({
  category,
  row: { isPart, item, start },
  scale,
}: {
  readonly category: string;
  readonly row: Placed;
  readonly scale: { readonly strongest: number; readonly total: number };
}) => {
  const strength = 0.3 + 0.7 * (item.weight / scale.strongest);
  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-4 sm:grid-cols-[13rem_minmax(0,1fr)_4rem] sm:px-5 ${isPart ? "pb-3" : "border-t border-rule py-3 first:border-t-0"}`}
    >
      <span className={isPart ? "pl-4" : ""}>
        <span
          className={`block text-pretty text-ink ${isPart ? "text-subhead" : "text-body font-semibold"}`}
        >
          {item.name}
        </span>
        <Details item={item} />
      </span>
      <span
        aria-hidden="true"
        className={`col-span-2 row-start-2 block rounded-sm sm:col-span-1 sm:row-start-auto ${isPart ? "h-3" : "h-7 bg-wash"}`}
      >
        <span
          className="block h-full rounded-sm border"
          style={{
            background: barBackground(category, isPart ? strength / 2 : strength),
            borderColor: barBorder(category, strength),
            marginLeft: percent(start / scale.total),
            width: percent(item.weight / scale.total),
          }}
        />
      </span>
      <span
        className={`text-right whitespace-nowrap tabular-nums ${isPart ? "text-subhead text-muted" : "text-body font-semibold text-ink"}`}
      >
        {formatWeight(item.weight)}
      </span>
    </li>
  );
};

/** The elements of a stage as steps to 100 %, in the colour the course has on the study plan. */
export const Weights = ({
  category,
  stage,
}: {
  readonly category: string;
  readonly stage: PudStage;
}) => {
  const scale = {
    strongest: Math.max(...stage.elements.map((element) => element.weight)),
    total: Math.max(totalWeight(stage), 1),
  };
  return (
    <ul>
      {placed(stage.elements).map((row, at) => (
        <Row category={category} key={`${String(at)}-${row.item.name}`} row={row} scale={scale} />
      ))}
    </ul>
  );
};
