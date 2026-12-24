import { SHEET } from "./pud-drawings.tsx";

const Pencil = () => (
  <g stroke="currentColor" strokeLinejoin="round" transform="translate(46 92) rotate(-18)">
    <rect fill={SHEET} height={68} rx={2} stroke="none" width={15} x={-7.5} y={-22} />
    <rect
      fill="currentColor"
      fillOpacity={0.16}
      height={68}
      rx={2}
      strokeWidth={2}
      width={15}
      x={-7.5}
      y={-22}
    />
    <path d="M-2.5-21V45M2.5-21V45" strokeOpacity={0.35} strokeWidth={1.5} />
    <path d="M-7.5-22L0-42L7.5-22Q3.5-25 0-22Q-3.5-25-7.5-22Z" fill={SHEET} strokeWidth={2} />
    <path d="M-2.7-34.8L0-42L2.7-34.8Q0-33.2-2.7-34.8Z" fill="currentColor" stroke="none" />
  </g>
);

const KEYS = [
  { width: 17, x: -41, y: -6 },
  { width: 17, x: -19.5, y: -6 },
  { width: 17, x: 2, y: -6 },
  { width: 17, x: -41, y: 13 },
  { width: 17, x: -19.5, y: 13 },
  { width: 17, x: 2, y: 13 },
  { width: 38.5, x: -41, y: 32 },
  { width: 17, x: 2, y: 32 },
  { width: 17.5, x: 23.5, y: 32 },
] as const;

const Keys = () => (
  <>
    {KEYS.map(({ width, x, y }) => (
      <rect
        fill={SHEET}
        height={14}
        key={`${String(x)} ${String(y)}`}
        rx={4.5}
        stroke="currentColor"
        strokeWidth={1.8}
        width={width}
        x={x}
        y={y}
      />
    ))}
    <path
      d="M-32.5 1h0M-11 1h0M-32.5 20h0M-11 20h0"
      opacity={0.45}
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth={4}
    />
    <path
      d="M10.5-2V4M7.5 1H13.5M8.3 17.8L12.7 22.2M12.7 17.8L8.3 22.2"
      stroke="currentColor"
      strokeLinecap="round"
      strokeOpacity={0.7}
      strokeWidth={1.8}
    />
    <g stroke="var(--ex)">
      <rect fill={SHEET} height={33} rx={5} width={17.5} x={23.5} y={-6} />
      <rect
        fill="var(--ex)"
        fillOpacity={0.18}
        height={33}
        rx={5}
        strokeWidth={2}
        width={17.5}
        x={23.5}
        y={-6}
      />
      <path d="M28.5 8.5H36M28.5 13.5H36" strokeLinecap="round" strokeWidth={2.2} />
    </g>
  </>
);

const CASE = { height: 106, rx: 12, width: 98, x: -49, y: -51 } as const;

const Body = () => (
  <>
    <rect {...CASE} fill={SHEET} />
    <rect {...CASE} fill="currentColor" fillOpacity={0.11} stroke="currentColor" strokeWidth={2} />
    <rect
      fill={SHEET}
      height={28}
      rx={6}
      stroke="currentColor"
      strokeWidth={2}
      width={82}
      x={-41}
      y={-42}
    />
    <text
      fill="currentColor"
      fontSize={13.5}
      fontWeight={700}
      letterSpacing={-0.2}
      textAnchor="end"
      x={34}
      y={-23}
    >
      0.4Н+0.6Э
    </text>
  </>
);

/** A calculator with a grading formula on its screen, a pencil behind it and the result. */
export const Calculator = () => (
  <>
    <Pencil />
    <g transform="translate(114 91) rotate(-5)">
      <rect {...CASE} fill="currentColor" fillOpacity={0.1} />
    </g>
    <g transform="translate(111 88) rotate(-5)">
      <Body />
      <Keys />
    </g>
    <g data-lift="">
      <path d="M101 24Q101 30 107 30Q101 30 101 36Q101 30 95 30Q101 30 101 24Z" fill="var(--ex)" />
      <g transform="translate(141 36) rotate(6)">
        <rect fill={SHEET} height={28} rx={14} width={54} x={-27} y={-14} />
        <rect fill="var(--ex)" height={23} rx={11.5} width={49} x={-24.5} y={-11.5} />
        <text fill={SHEET} fontSize={14} fontWeight={700} textAnchor="middle" y={5}>
          = 10
        </text>
      </g>
    </g>
  </>
);
