import type { ReactNode } from "react";

export type ResourceTone = "judge" | "legal" | "pud";

const SHEET = "var(--card)";

const TextLines = ({ x, y }: { readonly x: number; readonly y: number }) => (
  <path
    d={`M${String(x)} ${String(y)}h34m-34 9h40m-40 9h28`}
    opacity={0.35}
    stroke="currentColor"
    strokeLinecap="round"
    strokeWidth={3}
  />
);

/** Two sheets of a regulation, the front one marked with §. */
const Legal = () => (
  <>
    <g data-lift="" transform="rotate(9 128 70)">
      <rect
        fill={SHEET}
        height={104}
        opacity={0.75}
        rx={7}
        stroke="currentColor"
        strokeOpacity={0.3}
        width={76}
        x={86}
        y={24}
      />
    </g>
    <g transform="rotate(-6 92 80)">
      <rect
        fill={SHEET}
        height={104}
        rx={7}
        stroke="currentColor"
        strokeOpacity={0.45}
        width={76}
        x={56}
        y={30}
      />
      <text fill="currentColor" fontSize={34} fontWeight={700} x={67} y={67}>
        §
      </text>
      <TextLines x={69} y={82} />
    </g>
  </>
);

/** The weights of a grade as on a syllabus page: every bar starts where the previous one ends. */
const WEIGHTS = [
  { from: 0, to: 40 },
  { from: 40, to: 62 },
  { from: 62, to: 84 },
  { from: 84, to: 132 },
] as const;

const Pud = () => (
  <>
    {WEIGHTS.map(({ from, to }, row) => (
      <g key={from} transform={`translate(24 ${String(34 + row * 23)})`}>
        <rect fill="currentColor" height={15} opacity={0.1} rx={4} width={132} />
        <rect
          data-lift=""
          fill={row === WEIGHTS.length - 1 ? "var(--tile-b)" : "var(--tile-a)"}
          height={15}
          opacity={0.75}
          rx={4}
          width={to - from}
          x={from}
        />
      </g>
    ))}
  </>
);

/** A window of the editor with the prompt of Better Judge and an accepted run. */
const Judge = () => (
  <>
    <rect
      fill={SHEET}
      height={110}
      rx={9}
      stroke="currentColor"
      strokeOpacity={0.45}
      width={140}
      x={30}
      y={28}
    />
    <g fill="currentColor" opacity={0.45}>
      <circle cx={43} cy={40} r={3} />
      <circle cx={53} cy={40} r={3} />
      <circle cx={63} cy={40} r={3} />
    </g>
    <path
      d="M44 58l10 8-10 8M59 75h13"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={4.5}
    />
    <path
      d="M84 62h38m-38 11h24M44 92h52"
      opacity={0.3}
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth={4}
    />
    <g data-lift="">
      <rect fill="var(--ex)" height={20} rx={10} width={38} x={112} y={84} />
      <text fill="var(--card)" fontSize={12} fontWeight={700} textAnchor="middle" x={131} y={98.5}>
        OK
      </text>
    </g>
  </>
);

const SCENES: Readonly<Record<ResourceTone, ReactNode>> = {
  judge: <Judge />,
  legal: <Legal />,
  pud: <Pud />,
};

/** A drawing of what is behind the link, cut by the tile's lower edge. */
export const TileScene = ({ tone }: { readonly tone: ResourceTone }) => (
  <svg
    aria-hidden="true"
    className="pointer-events-none absolute right-10 bottom-0 h-25.5 w-36"
    data-scene=""
    viewBox="0 0 176 124"
  >
    {SCENES[tone]}
  </svg>
);
