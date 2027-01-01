/**
Splits long Markdown pages into parts for agents: page readers cut a text at about 100 000 characters.
`page-markdown.ts` writes the parts.
*/

/** Longer pages are split; no part may be longer either. `MAX_CHARS` in `pipeline/notes_lint/notes.py`. */
const MAX_CHARS = 90_000;
/** Neighbouring sections are collected into one part up to this length. */
const PART_CHARS = 40_000;

export type PartGroup = { readonly id: string; readonly title: string };

/** Where a section goes by its heading; `undefined` puts it into every part. */
export type GroupOf = (heading: string) => PartGroup | undefined;

export type MarkdownPart = {
  readonly groupId: string;
  readonly id: string;
  /** Headings of the sections inside. */
  readonly sections: readonly string[];
  readonly text: string;
  readonly title: string;
};

type Section = { readonly heading: string; readonly text: string };

/** The YAML block at the top of a source and the text under it. */
export const splitFrontMatter = (markdown: string): { body: string; frontMatter: string } => {
  const end = markdown.startsWith("---\n") ? markdown.indexOf("\n---\n", 3) : -1;
  const at = end === -1 ? 0 : end + "\n---\n".length;
  return { body: markdown.slice(at), frontMatter: markdown.slice(0, at) };
};

const HEADING = /^#{1,6} /u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;

const levelOf = (heading: string): number => heading.indexOf(" ");

/** `## Понятия[]{#sec_1} {#sec_glossary}` → `Понятия`. */
const headingText = (heading: string): string =>
  heading
    .slice(levelOf(heading))
    .replaceAll(/(?:\[\])?\{#[^{}]*\}/gu, "")
    .trim();

const FOOTNOTE = /^(\[\^[^\]]+\]):/u;

const fenceAfter = (line: string, fence: string | undefined): string | undefined => {
  const match = FENCE.exec(line);
  if (fence === undefined) {
    return match?.[1];
  }
  return match?.[1]?.startsWith(fence) === true && line.slice(match[0].length).trim() === ""
    ? undefined
    : fence;
};

/** The DOCX converter separates lines of a footnote with Markdown hard breaks. */
const takeNote = (
  notes: Map<string, string>,
  open: string | undefined,
  line: string,
): string | undefined => {
  const mark = FOOTNOTE.exec(line)?.[1];
  if (mark !== undefined) {
    notes.set(mark, line);
    return mark;
  }
  if (open !== undefined) {
    const note = notes.get(open) ?? "";
    if (line === "" || /^(?: {4}|\t)/u.test(line) || note.endsWith("  ")) {
      notes.set(open, `${note}\n${line}`);
      return open;
    }
  }
  return undefined;
};

/** Keep fenced code literal while collecting headings and footnotes in one pass. */
const scan = (text: string) => {
  const lines: string[] = [];
  const headings: { at: number; line: string }[] = [];
  const notes = new Map<string, string>();
  let fence: string | undefined;
  let open: string | undefined;
  for (const line of text.split("\n")) {
    const isInCode = fence !== undefined;
    fence = fenceAfter(line, fence);
    open = isInCode || fence !== undefined ? undefined : takeNote(notes, open, line);
    if (open !== undefined) {
      continue;
    }
    if (!isInCode && HEADING.test(line)) {
      headings.push({ at: lines.length, line });
    }
    lines.push(line);
  }
  return { lines, headings, notes };
};

/** Sections of the top heading level of the page. The text before the first one joins it. */
const sectionsOf = ({ lines, headings }: ReturnType<typeof scan>): Section[] => {
  const top = Math.min(...headings.map(({ line }) => levelOf(line)));
  const starts = headings.filter(({ line }) => levelOf(line) === top);
  return starts.map(({ at, line }, index) => {
    const end = starts[index + 1]?.at ?? lines.length;
    const text = lines.slice(index === 0 ? 0 : at, end).join("\n");
    return { heading: headingText(line), text: text.trim() };
  });
};

const lengthOf = (sections: readonly Section[]): number =>
  sections.reduce((sum, { text }) => sum + text.length, 0);

const pack = (sections: readonly Section[]): Section[][] => {
  const packs: Section[][] = [];
  for (const section of sections) {
    const last = packs.at(-1);
    if (last === undefined || lengthOf(last) + section.text.length > PART_CHARS) {
      packs.push([section]);
    } else {
      last.push(section);
    }
  }
  return packs;
};

type PartSources = {
  readonly notes: ReadonlyMap<string, string>;
  readonly sections: readonly Section[];
  readonly shared: readonly Section[];
};

const groupParts = (
  { id, title }: PartGroup,
  { notes, sections, shared }: PartSources,
): MarkdownPart[] => {
  const packs = pack(sections);
  return packs.map((packed, at) => {
    const number = String(at + 1);
    const text = [...shared, ...packed].map((section) => section.text).join("\n\n");
    const cited = [...notes].filter(([mark]) => text.includes(mark)).map(([, note]) => note.trim());
    return {
      groupId: id,
      id: packs.length === 1 ? id : `${id}-${number}`,
      sections: packed.map(({ heading }) => heading),
      text: [text, ...cited].join("\n\n"),
      title: packs.length === 1 ? title : `${title}, часть ${number}`,
    };
  });
};

export const checkPartLength = (id: string, text: string): void => {
  if (text.length > MAX_CHARS) {
    throw new Error(`part ${id} is longer than ${String(MAX_CHARS)} characters: add headings`);
  }
};

/** The parts of a long page, none for a page that is read whole. */
export const splitMarkdown = (markdown: string, groupOf: GroupOf): MarkdownPart[] => {
  if (markdown.length <= MAX_CHARS) {
    return [];
  }
  const parsed = scan(splitFrontMatter(markdown).body);
  const sections = sectionsOf(parsed).map((section) => ({
    group: groupOf(section.heading),
    section,
  }));
  const shared = sections.filter(({ group }) => group === undefined).map(({ section }) => section);
  const groups = new Map<string, PartGroup>();
  for (const { group } of sections) {
    if (group !== undefined && !groups.has(group.id)) {
      groups.set(group.id, group);
    }
  }
  const parts = [...groups.values()].flatMap((group) => {
    const own = sections.filter((entry) => entry.group?.id === group.id);
    return groupParts(group, {
      notes: parsed.notes,
      sections: own.map(({ section }) => section),
      shared,
    });
  });
  if (parts.length === 0) {
    throw new Error("a long page has no sections to split by");
  }
  for (const part of parts) {
    checkPartLength(part.id, part.text);
  }
  return parts;
};

const APPENDIX = /^Приложение(?!\p{L}) ?(\d*)/u;

/** An HSE document: the main text and every appendix apart. */
export const legalGroup: GroupOf = (heading) => {
  const appendix = APPENDIX.exec(heading);
  if (appendix === null) {
    return { id: "main", title: "Основной текст" };
  }
  const [, number = ""] = appendix;
  return { id: number === "" ? "app" : `app-${number}`, title: heading };
};

/** A page without groups of its own: neighbouring sections by length. */
export const plainGroup: GroupOf = () => ({ id: "part", title: "Текст страницы" });

const LECTURE_SECTION = /^(\d+)\. /u;

/** Course theory: the section «12. …» goes to the topic of lecture 12, the conventions to every part. */
export const theoryGroup =
  (topics: ReadonlyMap<number, PartGroup>): GroupOf =>
  (heading) => {
    const lecture = LECTURE_SECTION.exec(heading)?.[1];
    if (lecture === undefined) {
      return;
    }
    const topic = topics.get(Number(lecture));
    if (topic === undefined) {
      throw new Error(`theory section "${heading}" has no lecture with a topic`);
    }
    return topic;
  };
