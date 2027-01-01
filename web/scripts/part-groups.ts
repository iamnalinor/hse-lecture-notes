/**
How the long Markdown of a page is grouped into parts. Course theory follows the topics of the lectures:
`topic` in the front matter of a note, named in `content/program/topics.yaml`.
*/
import { z } from "zod";

import type { SitePage } from "../src/domain/seo.ts";

import {
  type GroupOf,
  legalGroup,
  type PartGroup,
  plainGroup,
  splitFrontMatter,
  theoryGroup,
} from "./markdown-parts.ts";

const TopicSchema = z.object({ id: z.string(), title: z.string() });
const TopicsSchema = z.record(z.string(), z.array(TopicSchema));
const NoteSchema = z.object({ lecture: z.int(), topic: z.string() });

/** The topic of every lecture of a course by its number. `notes` are paths under `content/`. */
const lectureTopics = async (
  content: URL,
  course: string,
  notes: readonly string[],
): Promise<Map<number, PartGroup>> => {
  const read = async (path: string): Promise<string> =>
    await Bun.file(new URL(path, content)).text();
  const courses = TopicsSchema.parse(Bun.YAML.parse(await read("program/topics.yaml")));
  const topics = courses[course] ?? [];
  const positions = new Map<string, number>();
  for (const [index, { id }] of topics.entries()) {
    const first = positions.get(id);
    if (first !== undefined) {
      throw new Error(
        `program/topics.yaml: duplicate topic ${id} at ${course}[${String(first)}] and ${course}[${String(index)}]`,
      );
    }
    positions.set(id, index);
  }
  const entries = await Promise.all(
    notes.map(async (path): Promise<[number, PartGroup]> => {
      const { frontMatter } = splitFrontMatter(await read(path));
      const note = NoteSchema.parse(Bun.YAML.parse(frontMatter.replaceAll(/^---$/gmu, "")));
      const topic = topics.find(({ id }) => id === note.topic);
      if (topic === undefined) {
        throw new Error(`${path}: topic ${note.topic} is not in program/topics.yaml`);
      }
      return [note.lecture, topic];
    }),
  );
  return new Map(entries);
};

/** `lectures` are the pages of the same course, `content` is the folder of the sources. */
export const pageGroups = async (
  { source = "" }: SitePage,
  lectures: readonly SitePage[],
  content: URL,
): Promise<GroupOf> => {
  if (source.startsWith("legal/")) {
    return legalGroup;
  }
  const course = /^theory\/(.+)\.md$/u.exec(source)?.[1];
  if (course === undefined) {
    return plainGroup;
  }
  const notes = lectures.map((lecture) => lecture.source).filter((path) => path !== undefined);
  return theoryGroup(await lectureTopics(content, course, notes));
};
