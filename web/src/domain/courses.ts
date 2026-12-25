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
  readonly name: string;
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
    id: "algebra",
    lecturer: "Михайлец Е. В.",
    lecturerUrl: "https://www.hse.ru/org/persons/229698931",
    name: "Алгебра",
    short: "Алгебра",
    summary:
      "Системы линейных уравнений, матрицы и определители. Комплексные числа и многочлены, векторная алгебра и аналитическая геометрия. Группы, кольца и поля, линейные пространства, операторы и квадратичные формы.",
    symbol: COURSE_SYMBOLS.determinant,
    weekdayDative: "средам",
  },
  {
    id: "calculus",
    lecturer: "Бельдиев И. С.",
    lecturerUrl: "https://www.hse.ru/org/persons/225516943",
    name: "Математический анализ",
    short: "Матан",
    summary:
      "Пределы последовательностей и функций, непрерывность, производная и исследование функций. Неопределенные и определенные интегралы, числовые и функциональные ряды, функции нескольких переменных и кратные интегралы.",
    symbol: COURSE_SYMBOLS.limit,
    weekdayDative: "пятницам",
  },
  {
    id: "discrete",
    lecturer: "Дашков Е. В.",
    lecturerUrl: "https://www.hse.ru/org/persons/104695093",
    name: "Дискретная математика",
    short: "Дискра",
    summary:
      "Математическая логика, индукция и арифметика целых чисел. Множества, отношения и мощности. Комбинаторика, порядки, графы, рекуррентные соотношения и производящие функции.",
    symbol: COURSE_SYMBOLS.divisibility,
    weekdayDative: "пятницам",
  },
  {
    id: "aiya",
    lecturer: "Белеванцев А. А.",
    lecturerUrl: "https://www.hse.ru/org/persons/501143275",
    name: "Алгоритмы и алгоритмические языки",
    short: "АиАЯ",
    summary:
      "Вычислимость и машины Тьюринга, программирование на C и основы C++. Списки, деревья, хеш-таблицы, алгоритмы сортировки и поиска.",
    symbol: COURSE_SYMBOLS.pointer,
    weekdayDative: "вторникам",
  },
  {
    id: "cpp",
    lecturer: "Шершаков С. А.",
    lecturerUrl: "https://www.hse.ru/staff/sshershakov",
    name: "Основы программирования на C++",
    short: "C++",
    summary:
      "Функции, ссылки и стандартная библиотека C++. Классы, наследование и управление ресурсами. Семантика перемещения, шаблоны, концепты и диапазоны.",
    symbol: COURSE_SYMBOLS.namespace,
    weekdayDative: "четвергам",
  },
];

export const findCourse = (id: string | undefined): CourseInfo | undefined =>
  COURSES.find((course) => course.id === id);
