import type { ReactNode } from "react";

export type ResourceTone = "calculator" | "grades" | "judge" | "legal" | "pud";

/** The sheet of the drawings: the background of the tile, whatever the theme. */
const SHEET = "var(--card)";

/** The wide card a drawing is set on. */
const Card = () => (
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
);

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

const MODULES = [1, 2, 3, 4] as const;
const TASKS = [
  { width: 62, y: 80 },
  { width: 78, y: 97 },
  { width: 50, y: 114 },
] as const;

/** A plan of the year: the four modules, as under the title of a syllabus page, and what is to be done in them. */
const Plan = () => (
  <>
    <Card />
    {MODULES.map((module) => (
      <g key={module} transform={`translate(${String(11 + module * 30)} 40)`}>
        <rect
          data-lift={module === 1 ? "" : undefined}
          fill="currentColor"
          height={22}
          opacity={module === 1 ? 1 : 0.16}
          rx={5}
          width={26}
        />
        <text
          data-lift={module === 1 ? "" : undefined}
          fill={module === 1 ? SHEET : "currentColor"}
          fontSize={13}
          fontWeight={700}
          textAnchor="middle"
          x={13}
          y={15.5}
        >
          {module}
        </text>
      </g>
    ))}
    {TASKS.map(({ width, y }) => (
      <g key={y} stroke="currentColor" strokeLinecap="round">
        <path
          d={`M43 ${String(y)}l3.5 3.5 6.5-7.5`}
          fill="none"
          strokeLinejoin="round"
          strokeWidth={3}
        />
        <path d={`M64 ${String(y)}h${String(width)}`} opacity={0.3} strokeWidth={4} />
      </g>
    ))}
  </>
);

/** A window of the editor with the prompt of Better Judge and an accepted run. */
const Judge = () => (
  <>
    <Card />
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

const WORKS = [
  { mark: 8, y: 48 },
  { mark: 10, y: 69 },
  { mark: 6, y: 90 },
] as const;

/** A sheet of marks: a bar for every work and the sum on a badge. */
const Grades = () => (
  <>
    <Card />
    {WORKS.map(({ mark, y }) => (
      <g key={y} stroke="currentColor" strokeLinecap="round" strokeWidth={7}>
        <path d={`M46 ${String(y)}h72`} opacity={0.16} />
        <path d={`M46 ${String(y)}h${String(mark * 7.2)}`} opacity={0.6} />
      </g>
    ))}
    <g data-lift="">
      <circle cx={146} cy={76} fill="currentColor" r={19} />
      <text fill={SHEET} fontSize={20} fontWeight={700} textAnchor="middle" x={146} y={83}>
        8
      </text>
    </g>
  </>
);

const KEY_ROWS = [72, 91, 110] as const;
const KEY_COLUMNS = [42, 72, 102, 132] as const;

/** A calculator: the total on its display and the keys, the last column of them in color. */
const Calculator = () => (
  <>
    <Card />
    <rect fill="currentColor" height={24} opacity={0.16} rx={5} width={116} x={42} y={40} />
    <text
      data-lift=""
      fill="currentColor"
      fontSize={17}
      fontWeight={700}
      textAnchor="end"
      x={151}
      y={58}
    >
      8,4
    </text>
    {KEY_ROWS.map((y) =>
      KEY_COLUMNS.map((x) => (
        <rect
          fill="currentColor"
          height={13}
          key={`${String(x)}-${String(y)}`}
          opacity={x === 132 ? 1 : 0.3}
          rx={4}
          width={26}
          x={x}
          y={y}
        />
      )),
    )}
  </>
);

const SCENES: Readonly<Record<ResourceTone, ReactNode>> = {
  calculator: <Calculator />,
  grades: <Grades />,
  judge: <Judge />,
  legal: <Legal />,
  pud: <Plan />,
};

/** A drawing of what is behind the link, cut by the tile's lower edge. */
export const TileScene = ({ tone }: { readonly tone: ResourceTone }) => (
  <svg
    aria-hidden="true"
    className="pointer-events-none absolute right-10 bottom-0 hidden h-25.5 w-36 @min-[60rem]:block"
    data-scene=""
    viewBox="0 0 176 124"
  >
    {SCENES[tone]}
  </svg>
);
