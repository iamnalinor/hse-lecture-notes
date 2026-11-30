/**
 * A block without a title of its own gets a placeholder in the index, `problem (13_dec04_sets)`
 * (scripts/search_corpus.py). It tells the model nothing its `ref` and kind do not, so tool output
 * leaves it out, and the student sees the kind and the document instead.
 */
type Named = { readonly block_kind: string; readonly doc_id: string; readonly title: string };

const KIND_NAMES: Readonly<Record<string, string>> = {
  axiom: "Аксиома",
  corollary: "Следствие",
  definition: "Определение",
  example: "Пример",
  lemma: "Лемма",
  problem: "Задача",
  proposition: "Утверждение",
  remark: "Замечание",
  section: "Раздел",
  theorem: "Теорема",
  ticket: "Билет",
};

export const isPlaceholderTitle = (b: Named): boolean => b.title === `${b.block_kind} (${b.doc_id})`;

/** The title for the model: none when it is a placeholder. */
export const ownTitle = (b: Named): { title?: string } =>
  isPlaceholderTitle(b) || !b.title ? {} : { title: b.title };

/** What the student sees for the block in a tool step: its title, else «Задача, лекция 13». */
export function readableLabel(b: Named): string {
  if (!isPlaceholderTitle(b) && b.title) return b.title;
  const lecture = /^(\d+)_/u.exec(b.doc_id)?.[1];
  const place = lecture ? `лекция ${Number(lecture)}` : b.doc_id;
  return `${KIND_NAMES[b.block_kind] ?? b.block_kind}, ${place}`;
}
