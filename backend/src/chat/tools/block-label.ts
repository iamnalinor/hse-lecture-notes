import { isNonEmpty } from "../../text";
/**
A block without a title of its own gets a placeholder in the index, `problem (13_dec04_sets)`
(pipeline/search_index/corpus.py). It tells the model nothing its `ref` and kind do not, so tool output
leaves it out, and the student sees the kind and the document instead.
*/
type Named = { readonly block_kind: string; readonly doc_id: string; readonly title: string };

const KIND_NAMES: Readonly<Record<string, string>> = {
  axiom: "Аксиома",
  clause: "Пункт",
  corollary: "Следствие",
  definition: "Определение",
  example: "Пример",
  legal_section: "Раздел документа",
  lemma: "Лемма",
  problem: "Задача",
  proposition: "Утверждение",
  remark: "Замечание",
  section: "Раздел",
  equation: "Формула",
  figure: "Рисунок",
  theorem: "Теорема",
  ticket: "Билет",
};

export const isPlaceholderTitle = (b: Named): boolean =>
  b.title === `${b.block_kind} (${b.doc_id})`;

/** The title for the model: none when it is a placeholder. */
export const ownTitle = (b: Named): { title?: string } =>
  isPlaceholderTitle(b) || !isNonEmpty(b.title) ? {} : { title: b.title };

/**
The unique id, for a block whose `ref` may lead to another one: a block without a label of its own has the
anchor of its section, and so do the prose of the section and its further parts.
*/
export const idIfShared = (b: {
  readonly anchor_id: null | string;
  readonly id: string;
  readonly section_id: null | string;
}): { id?: string } =>
  !isNonEmpty(b.anchor_id) || b.anchor_id === b.section_id ? { id: b.id } : {};

/** Course-wide documents, by `doc_id`: the slug is not for students. */
const COURSE_DOCS: readonly (readonly [RegExp, (n: string) => string])[] = [
  [/^theory$/u, () => "теория курса"],
  [/^kr(\d+)$/u, (n) => `подготовка к КР ${n}`],
  [/^colloq(\d+)$/u, (n) => `подготовка к коллоквиуму ${n}`],
  [/^exam(\d*)$/u, () => "подготовка к экзамену"],
  [/^quiz[-_]/u, () => "подготовка к квизу"],
];

const placeOf = (docId: string): string => {
  const lecture = /^(\d+)_/u.exec(docId)?.[1];
  if (isNonEmpty(lecture)) {
    return `лекция ${Number(lecture)}`;
  }
  for (const [pattern, name] of COURSE_DOCS) {
    const match = pattern.exec(docId);
    if (match !== null) {
      return name(match[1] ?? "");
    }
  }
  return docId;
};

/** What the student sees for the block in a tool step: its title, else «Задача, лекция 13». */
export function readableLabel(b: Named): string {
  return isPlaceholderTitle(b) || !isNonEmpty(b.title)
    ? `${KIND_NAMES[b.block_kind] ?? b.block_kind}, ${placeOf(b.doc_id)}`
    : b.title;
}
