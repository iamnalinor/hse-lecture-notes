/** The sheet of the drawings: the background of the tile, whatever the theme. */
export const SHEET = "var(--card)";

const MODULES = [1, 2, 3, 4] as const;
const TASKS = [
  { width: 62, y: 80 },
  { width: 78, y: 97 },
  { width: 50, y: 114 },
] as const;

/** A plan of the year: the four modules, as under the title of a syllabus page, and what is to be done in them. */
export const Plan = () => (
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

const STOPS = [
  { x: 40, y: 108 },
  { x: 92, y: 92 },
  { x: 74, y: 62 },
] as const;

/** The way through the year: a dashed road with stops, and the flag of the highest grade at the end. */
export const Route = () => (
  <>
    <path
      d="M26 112C50 104 78 112 96 94S62 76 76 60s38 2 52-14"
      fill="none"
      opacity={0.16}
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth={17}
    />
    <path
      d="M26 112C50 104 78 112 96 94S62 76 76 60s38 2 52-14"
      fill="none"
      stroke="currentColor"
      strokeDasharray="1 9"
      strokeLinecap="round"
      strokeWidth={3.5}
    />
    {STOPS.map(({ x, y }) => (
      <circle cx={x} cy={y} fill={SHEET} key={x} r={6} stroke="currentColor" strokeWidth={3.5} />
    ))}
    <ellipse cx={132} cy={92} fill="currentColor" opacity={0.18} rx={16} ry={4} />
    <g data-lift="">
      <path d="M132 91V30" stroke="var(--ex)" strokeLinecap="round" strokeWidth={4} />
      <path d="M133 30c12-6 20 6 35 0v27c-15 6-23-6-35 0z" fill="var(--ex)" />
      <text fill={SHEET} fontSize={16} fontWeight={700} textAnchor="middle" x={150} y={49}>
        10
      </text>
    </g>
  </>
);

type BlockProps = { readonly label: string; readonly shade: number };

const Block = ({ label, shade }: BlockProps) => (
  <>
    <rect fill={SHEET} height={42} rx={7} width={48} />
    <rect
      fill="currentColor"
      fillOpacity={shade}
      height={42}
      rx={7}
      stroke="currentColor"
      strokeWidth={2.5}
      width={48}
    />
    <text
      fill={shade === 1 ? SHEET : "currentColor"}
      fontSize={18}
      fontWeight={700}
      textAnchor="middle"
      x={24}
      y={27.5}
    >
      {label}
    </text>
  </>
);

/** What a grade is made of, as toy blocks: homework and tests hold the exam. */
export const Blocks = () => (
  <>
    <g transform="translate(30 81)">
      <Block label="ДЗ" shade={0.14} />
    </g>
    <g transform="translate(83 81)">
      <Block label="КР" shade={0.32} />
    </g>
    <g transform="rotate(-7 80 57)">
      <g data-lift="">
        <g transform="translate(55 36)">
          <Block label="Э" shade={1} />
        </g>
      </g>
    </g>
    <g data-lift="">
      <circle cx={146} cy={53} fill="var(--ex)" r={17} />
      <text fill={SHEET} fontSize={17} fontWeight={700} textAnchor="middle" x={146} y={59}>
        10
      </text>
    </g>
  </>
);

/** An open textbook: the weights of a grade on the left page, a circled ten on the right one. */
export const Textbook = () => (
  <g
    fill={SHEET}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={2.6}
  >
    <g transform="rotate(-9 103 88)">
      <path
        d="M43 57Q74 49 103 63Q132 49 163 57V123Q134 116 111 128Q103 135 95 128Q72 116 43 123Z"
        fill="currentColor"
      />
      <path d="M47 54Q76 48 103 61Q130 48 159 54V118Q132 112 103 126Q74 112 47 118Z" />
      <path d="M51 47Q80 43 103 60Q126 43 155 47V111Q126 107 103 124Q80 107 51 111Z" />
      <path d="M51 47Q80 43 103 60V124Q80 107 51 111Z" fill="currentColor" opacity={0.1} />
      <path d="M103 60V123" />
      <path d="M134 47V60L140 55L146 60V46Z" fill="var(--ex)" stroke="var(--ex)" />
      <path
        d="M61 58Q77 57 92 66M61 97Q77 96 92 105M61 104Q72 103 80 106"
        fill="none"
        opacity={0.65}
      />
      <g fill="none" strokeWidth={3} transform="rotate(10 77 80)">
        <path d="M72 71H60L68 80L60 89H72M82 87L93 73" />
        <circle cx={83} cy={75} r={2.4} />
        <circle cx={92} cy={85} r={2.4} />
      </g>
      <g transform="translate(0 3)">
        <g data-lift="" stroke="var(--ex)" strokeWidth={3.3}>
          <path d="M135 71C114 69 102 105 127 104C151 103 158 66 131 70" />
          <path d="M119 86L124 81V95M137 78C130 77 126 94 134 94C141 94 145 78 137 78Z" />
        </g>
      </g>
    </g>
    <path
      d="M70 23Q71 33 79 34Q71 35 70 44Q69 35 61 34Q69 33 70 23Z"
      data-lift=""
      fill="currentColor"
    />
    <path d="M92 29V37M88 33H96M35 46L41 51M46 39L48 46" />
  </g>
);
