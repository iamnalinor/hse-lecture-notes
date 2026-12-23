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
  /** Absent until the lecturer of this year is confirmed; `url` is the profile on hse.ru. */
  readonly lecturer?: { readonly name: string; readonly url: string };
  readonly weekday: string;
  readonly weekdayDative: string;
  /** TeX shown in the corner of the course card. */
  readonly symbol: CourseSymbol;
  readonly summary: string;
};

export const COURSES: readonly CourseInfo[] = [
  {
    id: "algebra",
    lecturer: { name: "Михайлец Е. В.", url: "https://www.hse.ru/org/persons/229698931" },
    name: "Алгебра",
    short: "Алгебра",
    summary:
      "Матрицы и метод Гаусса, определители, обратная матрица, ранг и системы линейных уравнений; комплексные числа и многочлены; векторы, прямые и плоскости в пространстве; начала общей алгебры.",
    symbol: COURSE_SYMBOLS.determinant,
    weekday: "Среда",
    weekdayDative: "средам",
  },
  {
    id: "calculus",
    lecturer: { name: "Бельдиев И. С.", url: "https://www.hse.ru/org/persons/225516943" },
    name: "Математический анализ",
    short: "Матан",
    summary:
      "Логика и индукция, пределы последовательностей, точные грани и критерий Коши; предел и непрерывность функции; производная, теоремы о среднем, исследование функций, правило Лопиталя и формула Тейлора.",
    symbol: COURSE_SYMBOLS.limit,
    weekday: "Пятница",
    weekdayDative: "пятницам",
  },
  {
    id: "discrete",
    lecturer: { name: "Дашков Е. В.", url: "https://www.hse.ru/org/persons/104695093" },
    name: "Дискретная математика",
    short: "Дискра",
    summary:
      "Высказывания и предикаты, индукция, делимость и сравнения по модулю; множества, отношения и функции, мощность множеств; комбинаторика, порядки и эквивалентности.",
    symbol: COURSE_SYMBOLS.divisibility,
    weekday: "Пятница",
    weekdayDative: "пятницам",
  },
  {
    id: "aiya",
    lecturer: { name: "Белеванцев А. А.", url: "https://www.hse.ru/org/persons/501143275" },
    name: "Алгоритмы и алгоритмические языки",
    short: "АиАЯ",
    summary:
      "Теория алгоритмов: машина Тьюринга, универсальная машина, алгоритмическая неразрешимость; язык C изнутри; базовые структуры данных и алгоритмы: списки, деревья, хеш-таблицы, сортировка и поиск.",
    symbol: COURSE_SYMBOLS.pointer,
    weekday: "Вторник",
    weekdayDative: "вторникам",
  },
  {
    id: "cpp",
    name: "Основы программирования на C++",
    short: "C++",
    summary:
      "Сборка программы и заголовочные файлы, функции, ссылки и константность; стандартная библиотека: контейнеры, итераторы, строки и потоки; классы, управление ресурсами, наследование и шаблоны.",
    symbol: COURSE_SYMBOLS.namespace,
    weekday: "Четверг",
    weekdayDative: "четвергам",
  },
];

export const findCourse = (id: string | undefined): CourseInfo | undefined =>
  COURSES.find((course) => course.id === id);

export const lecturerName = ({ lecturer }: CourseInfo): string =>
  lecturer?.name ?? "Лектор уточняется";
