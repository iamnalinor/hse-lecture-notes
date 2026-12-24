import { categoryColor } from "#web/shared/ui/category-color.ts";

import type { VolumePart } from "./volume.ts";

export type WorkloadScale = "bar" | "steps";

type Props = { readonly category: string; readonly parts: readonly VolumePart[] };

type Placed = VolumePart & { readonly fill: string; readonly start: number };

const SHADES = [100, 68, 42, 24] as const;

const percent = (share: number): string => `${String(share * 100)}%`;

/** Every kind of work starts where the previous one ended, each in a lighter shade of the course's colour. */
const placed = ({ category, parts }: Props): readonly Placed[] => {
  const total = parts.reduce((sum, part) => sum + part.hours, 0);
  let start = 0;
  return parts.map((part, at) => {
    const from = start;
    start += part.hours / total;
    const shade = SHADES[Math.min(at, SHADES.length - 1)] ?? 100;
    return {
      ...part,
      fill: `color-mix(in srgb, ${categoryColor(category)} ${String(shade)}%, var(--card))`,
      start: from,
    };
  });
};

const Bar = ({ rows }: { readonly rows: readonly Placed[] }) => (
  <div>
    <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full">
      {rows.map(({ fill, hours, name }) => (
        <span key={name} style={{ background: fill, flexBasis: 0, flexGrow: hours }} />
      ))}
    </div>
    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-subhead">
      {rows.map(({ fill, hours, name }) => (
        <div className="flex items-center gap-2" key={name}>
          <dt className="flex items-center gap-2 text-muted">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: fill }}
            />
            {name}
          </dt>
          <dd className="font-semibold tabular-nums">{String(hours)} ч</dd>
        </div>
      ))}
    </dl>
  </div>
);

const Steps = ({ rows }: { readonly rows: readonly Placed[] }) => {
  const total = rows.reduce((sum, row) => sum + row.hours, 0);
  return (
    <dl className="grid gap-y-2 text-subhead">
      {rows.map(({ fill, hours, name, start }) => (
        <div
          className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_3rem] items-center gap-3"
          key={name}
        >
          <dt className="text-muted">{name}</dt>
          <dd className="col-span-2 grid grid-cols-subgrid items-center text-right font-semibold tabular-nums">
            <span aria-hidden="true" className="h-3.5 overflow-hidden rounded-sm bg-wash">
              <span
                className="block h-full rounded-sm"
                style={{
                  background: fill,
                  marginLeft: percent(start),
                  width: percent(hours / total),
                }}
              />
            </span>
            <span>{String(hours)} ч</span>
          </dd>
        </div>
      ))}
    </dl>
  );
};

/** What the hours of the course are made of. */
export const Workload = ({ scale, ...props }: Props & { readonly scale: WorkloadScale }) => {
  const rows = placed(props);
  return scale === "bar" ? <Bar rows={rows} /> : <Steps rows={rows} />;
};
