import { COURSE_SYMBOLS, type CourseSymbol } from "../../src/domain/courses.ts";

type Glyph = readonly [
  text: string,
  face: "italic" | "mono" | "roman",
  size: number,
  x: number,
  y: number,
];

const SIZE = 65.34;
const BASELINE = 117;

// KaTeX glyph positions on the 1200px-wide cover.
export const SYMBOLS: Readonly<Record<CourseSymbol, readonly Glyph[]>> = {
  [COURSE_SYMBOLS.determinant]: [
    ["det", "roman", SIZE, 978.109375, BASELINE],
    ["A", "italic", SIZE, 1079, BASELINE],
  ],
  [COURSE_SYMBOLS.divisibility]: [
    ["a", "italic", SIZE, 1011.71875, BASELINE],
    ["∣", "roman", SIZE, 1063.859375, BASELINE],
    ["b", "italic", SIZE, 1100, BASELINE],
  ],
  [COURSE_SYMBOLS.limit]: [
    ["lim", "roman", SIZE, 961.84375, BASELINE],
    ["a", "italic", SIZE, 1062.734375, BASELINE],
    ["n", "italic", SIZE * 0.7, 1096.734375, 126.796875],
  ],
  [COURSE_SYMBOLS.namespace]: [["std::", "mono", SIZE, 957.7, BASELINE]],
  [COURSE_SYMBOLS.pointer]: [["*p++", "mono", SIZE, 992, BASELINE]],
};
