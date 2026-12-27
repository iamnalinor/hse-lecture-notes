import NAMES from "../../../content/program/course-names.json" with { type: "json" };

/** The year the notes are written in: page titles, descriptions, covers and the current sources. */
export const ACADEMIC_YEAR = "2026/27";

export type CourseId = "aiya" | "algebra" | "calculus" | "cpp" | "discrete";

export const COURSE_SYMBOLS = {
  determinant: "\\det A",
  divisibility: "a \\mid b",
  limit: "\\lim a_n",
  namespace: "\\texttt{std::}",
  pointer: "\\texttt{*p++}",
} as const;

export type CourseSymbol = (typeof COURSE_SYMBOLS)[keyof typeof COURSE_SYMBOLS];

export type CourseInfo = {
  readonly id: CourseId;
  /** The official name: headings, cards and search engines. */
  readonly name: string;
  /** The name for tight places: the header, the search, the list of recent lectures. */
  readonly short: string;
  readonly lecturer: string;
  /** The lecturer's profile on hse.ru. */
  readonly lecturerUrl: string;
  readonly weekdayDative: string;
  /** TeX shown in the corner of the course card. */
  readonly symbol: CourseSymbol;
  readonly summary: string;
};

export const COURSES: readonly CourseInfo[] = [
  {
    ...NAMES.algebra,
    id: "algebra",
    lecturer: "Михайлец Е. В.",
    lecturerUrl: "https://www.hse.ru/org/persons/229698931",
    summary:
      "Матрицы, определители и системы линейных уравнений. Комплексные числа и многочлены, векторы, прямые и плоскости. Группы, кольца и поля. Линейные пространства и операторы, квадратичные формы, кривые и поверхности второго порядка.",
    symbol: COURSE_SYMBOLS.determinant,
    weekdayDative: "средам",
  },
  {
    ...NAMES.calculus,
    id: "calculus",
    lecturer: "Бельдиев И. С.",
    lecturerUrl: "https://www.hse.ru/org/persons/225516943",
    summary:
      "Пределы, непрерывность, производная и исследование функций. Неопределенные, определенные и несобственные интегралы. Числовые, функциональные и степенные ряды. Функции многих переменных: экстремумы, неявные функции, кратные интегралы.",
    symbol: COURSE_SYMBOLS.limit,
    weekdayDative: "пятницам",
  },
  {
    ...NAMES.discrete,
    id: "discrete",
    lecturer: "Дашков Е. В.",
    lecturerUrl: "https://www.hse.ru/org/persons/104695093",
    summary:
      "Логика, индукция и рекурсия. Деление с остатком, сравнения и RSA. Множества, отношения и мощности, комбинаторика, порядки и графы. Конечные разности, рекурренты и производящие функции.",
    symbol: COURSE_SYMBOLS.divisibility,
    weekdayDative: "пятницам",
  },
  {
    ...NAMES.aiya,
    id: "aiya",
    lecturer: "Белеванцев А. А.",
    lecturerUrl: "https://www.hse.ru/org/persons/501143275",
    summary:
      "Машины Тьюринга и неразрешимость. Язык C: указатели, структуры, динамическая память, сборка программ. Сложность алгоритмов, поиск подстроки, списки, сортировки, деревья и хеш-таблицы. Основы C++.",
    symbol: COURSE_SYMBOLS.pointer,
    weekdayDative: "вторникам",
  },
  {
    ...NAMES.cpp,
    id: "cpp",
    lecturer: "Шершаков С. А.",
    lecturerUrl: "https://www.hse.ru/staff/sshershakov",
    summary:
      "Функции, ссылки и константность, контейнеры, строки и потоки стандартной библиотеки. Классы, перегрузка операторов, наследование и полиморфизм. Исключения, RAII, умные указатели и перемещение. Шаблоны, концепты и диапазоны.",
    symbol: COURSE_SYMBOLS.namespace,
    weekdayDative: "четвергам",
  },
];

export const findCourse = (id: string | undefined): CourseInfo | undefined =>
  COURSES.find((course) => course.id === id);
