import type { VolumePart } from "./volume.ts";

/** A colour per kind of work, the same on every syllabus; the hours without a teacher stay grey. */
const COLORS: Readonly<Record<string, string>> = {
  лекции: "bg-def",
  "онлайн-часы": "bg-def/40",
  "практические занятия": "bg-flash",
  семинары: "bg-ex",
};
const colorOf = (name: string): string => COLORS[name] ?? "bg-faint/25";

/** What the hours of the course are made of: one bar and the hours of each part under it. */
export const Workload = ({ parts }: { readonly parts: readonly VolumePart[] }) => (
  <div>
    <div aria-hidden="true" className="flex h-3 gap-[3px] overflow-hidden rounded-full">
      {parts.map(({ hours, name }) => (
        <span
          className={`basis-0 rounded-[3px] ${colorOf(name)}`}
          key={name}
          style={{ flexGrow: hours }}
        />
      ))}
    </div>
    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-subhead">
      {parts.map(({ hours, name }) => (
        <div className="flex items-center gap-2" key={name}>
          <dt className="flex items-center gap-2 text-muted">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${colorOf(name)}`} />
            {name}
          </dt>
          <dd className="font-semibold tabular-nums">{String(hours)} ч</dd>
        </div>
      ))}
    </dl>
  </div>
);
