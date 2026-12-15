import type { JSX } from "react";

import { Link } from "react-router";

import { paths } from "#web/domain/paths.ts";

import "./notes-not-found.css";

// Mirrors the Better Judge 404 without adding the contest bundle to the notes shell.
const GLYPH_4 = [
  ".....###..",
  "....####..",
  "...#####..",
  "..######..",
  ".###.###..",
  "###..###..",
  "###..###..",
  "###..###..",
  "##########",
  "##########",
  "##########",
  ".....###..",
  ".....###..",
  ".....###..",
] as const;

const GLYPH_0 = [
  "..######..",
  ".########.",
  "##########",
  "####..####",
  "###....###",
  "###....###",
  "###....###",
  "###....###",
  "###....###",
  "###....###",
  "####..####",
  "##########",
  ".########.",
  "..######..",
] as const;

const CELL_U = 36;
const GRID_COLS = 84;
const GRID_ROWS = 48;
const GLYPH_ROW_OFFSET = 17;

const isCellOn = (rows: readonly string[], row: number, col: number): boolean => {
  const line = rows[row];
  return line !== undefined && col >= 0 && col < line.length && line[col] === "#";
};

const collectCellEdges = (
  rows: readonly string[],
  pos: { readonly row: number; readonly col: number; readonly ox: number },
  edges: string[],
): void => {
  const { col, ox, row } = pos;
  const x = (ox + col) * CELL_U;
  const y = (GLYPH_ROW_OFFSET + row) * CELL_U;
  if (!isCellOn(rows, row - 1, col)) {
    edges.push(`M${x} ${y}h${CELL_U}`);
  }
  if (!isCellOn(rows, row + 1, col)) {
    edges.push(`M${x} ${y + CELL_U}h${CELL_U}`);
  }
  if (!isCellOn(rows, row, col - 1)) {
    edges.push(`M${x} ${y}v${CELL_U}`);
  }
  if (!isCellOn(rows, row, col + 1)) {
    edges.push(`M${x + CELL_U} ${y}v${CELL_U}`);
  }
};

const buildGridGlyph = (rows: readonly string[], ox: number): string => {
  const edges: string[] = [];
  for (let row = 0; row < rows.length; row += 1) {
    const line = rows[row] ?? "";
    for (let col = 0; col < line.length; col += 1) {
      if (isCellOn(rows, row, col)) {
        collectCellEdges(rows, { row, col, ox }, edges);
      }
    }
  }
  return edges.join("");
};

const GRID_4_LEFT = buildGridGlyph(GLYPH_4, 26);
const GRID_0 = buildGridGlyph(GLYPH_0, 37);
const GRID_4_RIGHT = buildGridGlyph(GLYPH_4, 48);

const PixelBackdrop = (): JSX.Element => {
  const vbW = GRID_COLS * CELL_U;
  const vbH = GRID_ROWS * CELL_U;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
    >
      <svg
        className="h-auto max-w-none flex-none"
        style={{ width: "clamp(1540px, 210vw, 3024px)" }}
        viewBox={`0 0 ${vbW} ${vbH}`}
      >
        <defs>
          <pattern
            height={CELL_U}
            id="notes-nf-px-pat"
            patternUnits="userSpaceOnUse"
            width={CELL_U}
          >
            <path
              d={`M ${CELL_U} 0 L 0 0 0 ${CELL_U}`}
              data-notes-grid-line=""
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
          <radialGradient cx="50%" cy="50%" id="notes-nf-px-fade" r="34%">
            <stop offset="35%" stopColor="white" stopOpacity="1" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <mask id="notes-nf-px-mask">
            <rect fill="url(#notes-nf-px-fade)" height={vbH} width={vbW} x={0} y={0} />
          </mask>
        </defs>
        <rect
          fill="url(#notes-nf-px-pat)"
          height={vbH}
          mask="url(#notes-nf-px-mask)"
          width={vbW}
          x={0}
          y={0}
        />
        <path
          d={`${GRID_4_LEFT}${GRID_4_RIGHT}`}
          data-notes-stroke-four=""
          vectorEffect="non-scaling-stroke"
        />
        <path d={GRID_0} data-notes-stroke-zero="" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
};

export const NotesNotFound = (): JSX.Element => (
  <main className="relative flex flex-1 items-center overflow-hidden bg-paper">
    <PixelBackdrop />
    <div className="relative z-10 mx-auto w-full max-w-[1088px] px-4 py-16 sm:px-6">
      <div className="mx-auto flex max-w-[460px] flex-col items-center text-center">
        <h1 className="m-0 text-headline font-bold tracking-[-0.02em] text-ink sm:text-[36px] sm:leading-[42px]">
          Такой страницы нет
        </h1>
        <p className="m-0 mt-3 text-body leading-[24px] text-muted">
          Возможно, ссылка устарела: лекцию переименовали или убрали.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            className="inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-subhead font-semibold text-paper no-underline motion-safe:transition-colors motion-safe:active:scale-97"
            data-notes-not-found-action=""
            to={paths.home()}
          >
            На главную
          </Link>
        </div>
      </div>
    </div>
  </main>
);
