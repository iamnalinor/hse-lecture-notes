/**
Collects and validates the site's starter chat questions from `content/chat-suggestions/*.yaml`.

Run directly with Bun:
  bun scripts/chat-suggestions.ts         # prints JSON to stdout (used by vite.config.ts)
  bun scripts/chat-suggestions.ts --check # validates, and asks every lecture to have questions
*/
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_CONTENT_DIR = path.join(ROOT, "content");
const SOURCE_DIR = "chat-suggestions";
const MIN_QUESTIONS = 3;
const MAX_LENGTH = 110;
const HOME_KEY = "@home";

type Entry = readonly [string, readonly string[]];

type CourseFileInput = {
  readonly courses: ReadonlySet<string>;
  readonly data: Readonly<Record<string, unknown>>;
  readonly fileName: string;
  readonly root: string;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Site sections with documents of their own, next to the courses. */
const SECTIONS: ReadonlySet<string> = new Set(["legal", "programs"]);

const isFile = (filePath: string): boolean =>
  statSync(filePath, { throwIfNoEntry: false })?.isFile() === true;

const checkList = (where: string, value: unknown): readonly string[] => {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === "string")) {
    throw new Error(`${where}: expected a list of strings`);
  }
  const questions = value;
  if (questions.length < MIN_QUESTIONS) {
    throw new Error(
      `${where}: need at least ${String(MIN_QUESTIONS)} questions, found ${String(questions.length)}`,
    );
  }
  if (new Set(questions).size !== questions.length) {
    throw new Error(`${where}: questions repeat`);
  }
  for (const question of questions) {
    if (question.trim() !== question) {
      throw new Error(`${where}: a question has a space at an end: ${JSON.stringify(question)}`);
    }
    // Code points, as `maxLength` of the schema counts them: the same limit for an editor and for the build.
    if (question === "" || [...question].length > MAX_LENGTH) {
      throw new Error(
        `${where}: question is empty or longer than ${String(MAX_LENGTH)} code points: ${JSON.stringify(question.slice(0, 40))}`,
      );
    }
  }
  return questions;
};

const hasDoc = (root: string, course: string, docId: string): boolean => {
  if (course === "legal") {
    return isFile(path.join(root, "legal", `${docId}.md`));
  }
  if (course === "programs") {
    return isFile(path.join(root, "pud", `${docId}.yaml`));
  }
  if (docId === "theory") {
    return isFile(path.join(root, docId, `${course}.md`));
  }
  return (
    isFile(path.join(root, "notes", course, `${docId}.md`)) ||
    isFile(path.join(root, "prep", course, `${docId}.md`))
  );
};

const readYamlRecord = (filePath: string, fileName: string): Readonly<Record<string, unknown>> => {
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${fileName}: ${message}`, { cause: error });
  }
  if (parsed === null || parsed === undefined) {
    return {};
  }
  if (!isRecord(parsed)) {
    throw new Error(`${fileName}: expected a YAML mapping`);
  }
  return parsed;
};

const collectCourseEntries = ({
  courses,
  data,
  fileName,
  root,
}: CourseFileInput): readonly Entry[] => {
  const course = fileName.slice(0, -".yaml".length);
  if (!SECTIONS.has(course) && !courses.has(course)) {
    throw new Error(`${fileName}: no course notes/${course}/`);
  }
  const courseEntry: Entry = [course, checkList(`${fileName}: course`, data["course"])];
  const rawDocs = data["docs"];
  if (rawDocs === null || rawDocs === undefined) {
    return [courseEntry];
  }
  if (!isRecord(rawDocs)) {
    throw new Error(`${fileName}: docs: expected a mapping`);
  }
  const docEntries = Object.entries(rawDocs).map(([docId, questions]): Entry => {
    if (!hasDoc(root, course, docId)) {
      throw new Error(`${fileName}: no page ${docId}`);
    }
    return [`${course}/${docId}`, checkList(`${fileName}: ${docId}`, questions)];
  });
  return [courseEntry, ...docEntries];
};

/** Returns the configured question pools keyed by page ID (`@home`, `<course>`, `<course>/<id>`). */
export const collectChatSuggestions = (
  root: string = DEFAULT_CONTENT_DIR,
): Readonly<Record<string, readonly string[]>> => {
  const source = path.join(root, SOURCE_DIR);
  const notesEntries = readdirSync(path.join(root, "notes"), { withFileTypes: true });
  const courses = new Set(
    notesEntries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
  );
  const yamlFiles = readdirSync(source)
    .filter((name) => name.endsWith(".yaml"))
    .toSorted((left, right) => left.localeCompare(right));

  const entries = yamlFiles.flatMap((fileName): readonly Entry[] => {
    const data = readYamlRecord(path.join(source, fileName), fileName);
    return fileName === "home.yaml"
      ? [[HOME_KEY, checkList(`${fileName}: questions`, data["questions"])]]
      : collectCourseEntries({ courses, data, fileName, root });
  });

  const result: Readonly<Record<string, readonly string[]>> = Object.fromEntries(entries);
  if (!Object.hasOwn(result, HOME_KEY)) {
    throw new Error(`no ${SOURCE_DIR}/home.yaml`);
  }
  return result;
};

/** Lectures without questions of their own. The site falls back to the course's, so only the check asks for all. */
export const lecturesWithoutQuestions = (
  data: Readonly<Record<string, readonly string[]>>,
  root: string = DEFAULT_CONTENT_DIR,
): readonly string[] =>
  readdirSync(path.join(root, "notes"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => `${path.basename(entry.parentPath)}/${entry.name.slice(0, -".md".length)}`)
    .filter((key) => !Object.hasOwn(data, key))
    .toSorted((left, right) => left.localeCompare(right));

if (import.meta.main) {
  const data = collectChatSuggestions();
  const missing = process.argv.includes("--check") ? lecturesWithoutQuestions(data) : [];
  if (missing.length > 0) {
    console.error(
      `chat-suggestions: add the lectures to \`docs\` of their course file: ${missing.join(", ")}`,
    );
    process.exit(1);
  }
  if (process.argv.includes("--check")) {
    console.log(`chat-suggestions valid (${String(Object.keys(data).length)} pages)`);
  } else {
    process.stdout.write(`${JSON.stringify(data)}\n`);
  }
}
