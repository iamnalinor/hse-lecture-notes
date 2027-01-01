import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";

// The Worker accepts exactly the homework ids the web app renders, so they share the check.
/* eslint-disable import-x/no-relative-packages -- see above */
import {
  normalizeHomeworkStudentName,
  readHomeworkProblems,
  readHomeworkStatus,
} from "../../../../web/src/domain/contest-solutions/homework-row";
/* eslint-enable import-x/no-relative-packages -- back to the default */
import {
  type Group,
  isHomeworkId,
  type Problems,
  safeEtag,
  type Status,
  type Students,
} from "../source";

function check(isValid: boolean): asserts isValid {
  if (!isValid) {
    throw new Error("Invalid AIYA group page");
  }
}

function attr(node: Tree.Element, name: string): string {
  return node.attrs.find((a) => a.name === name)?.value ?? "";
}

function children(node: Tree.ParentNode): Tree.Element[] {
  return node.childNodes.filter((n): n is Tree.Element => "tagName" in n);
}

function find(node: Tree.ParentNode, tag: string): Tree.Element[] {
  const elements = children(node);
  return [...elements.filter((e) => e.tagName === tag), ...elements.flatMap((e) => find(e, tag))];
}

function only(nodes: Tree.Element[]): Tree.Element {
  check(nodes.length === 1 && nodes[0] !== undefined);
  return nodes[0];
}

function content(node: Tree.ParentNode): string {
  return node.childNodes
    .map((n) => {
      if ("value" in n) {
        return n.value;
      }
      return "childNodes" in n ? content(n) : "";
    })
    .join("")
    .trim()
    .replaceAll(/\s+/gu, " ");
}

const months =
  "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(" ");
/** `null` for a day or a time that does not exist. */
function moscowTime(date: RegExpExecArray): null | number {
  const month = months.indexOf((date[2] ?? "").toLowerCase());
  const day = Number(date[1]);
  const hour = Number(date[4]);
  const minute = Number(date[5]);
  const local = Date.UTC(Number(date[3]), month, day, hour, minute);
  const isReal = month !== -1 && hour < 24 && minute < 60 && new Date(local).getUTCDate() === day;
  return isReal ? local - 3 * 3_600_000 : null;
}
function generatedAt(footer: string, modified: null | string): number {
  const parsed = new Date(modified ?? "");
  const header = parsed.toUTCString() === modified ? parsed.getTime() : NaN;
  const date = /Обновлено (\d{1,2}) (\p{L}+) (\d{4}) в (\d{1,2}):(\d{2})/iu.exec(footer);
  if (date === null) {
    check(Number.isFinite(header));
    return header;
  }
  const ms = moscowTime(date);
  check(ms !== null);
  if (!Number.isFinite(header)) {
    return ms;
  }
  check(header - (header % 60_000) === ms);
  return header;
}

export class UnknownStatus extends Error {}

function status(cell: Tree.Element): Status {
  check(attr(cell, "class") === "dot" && content(cell) === "");
  if (children(cell).length === 0) {
    return null;
  }
  const src = attr(only(find(cell, "img")), "src");
  const code = readHomeworkStatus(src);
  if (code === null) {
    throw new UnknownStatus();
  }
  return code;
}

function rowData(row: Tree.Element): [string, Problems] {
  const [student, ...cells] = children(row);
  check(student !== undefined && attr(student, "class") === "student");
  const name = normalizeHomeworkStudentName(content(student));
  check(name.length > 0 && !name.includes("�"));
  const problems = readHomeworkProblems(
    cells,
    (cell) => (cell.tagName === "td" ? content(cell) : null),
    (cell) => cell.tagName === "td" && attr(cell, "class") === "dot",
  );
  check(problems?.every(({ number }) => isHomeworkId(number)) === true);
  return [name, Object.fromEntries(problems.map(({ number, marker }) => [number, status(marker)]))];
}

/** The deadline stands in the paragraph after its heading. Without a readable one the statuses still count. */
function readDeadline(block: Tree.Element): null | number {
  for (const parent of [block, ...find(block, "div")]) {
    const elements = children(parent);
    const at = elements.findIndex(
      (e) => e.tagName === "h2" && content(e) === "Крайний срок загрузки в систему",
    );
    const next = elements[at + 1];
    if (at !== -1 && next !== undefined) {
      const date = /^(\d{1,2}) (\p{L}+) (\d{4}) (\d{1,2}):(\d{2}) MSK$/u.exec(content(next));
      return date === null ? null : moscowTime(date);
    }
  }
  return null;
}

type Contest = {
  readonly id: string;
  readonly students: Students;
  readonly deadline: null | number;
};

function readContest(block: Tree.Element): Contest {
  const ids = find(block, "a")
    .map((a) =>
      new URL(attr(a, "href"), "https://contest.solutions").searchParams.get("contest_id"),
    )
    .filter((id) => id !== null);
  const id = ids[0];
  check(ids.length === 1 && id !== undefined && isHomeworkId(id));
  const table = only(find(block, "table"));
  const rows = find(table, "tr");
  check(rows.length > 0 && table.sourceCodeLocation?.endTag !== undefined);
  const entries = rows.map((row) => rowData(row));
  entries.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  const students = Object.fromEntries(entries);
  check(Object.keys(students).length === rows.length);
  return { id, students, deadline: readDeadline(block) };
}

function parseContests(doc: Tree.Document): Required<Pick<Group, "contests" | "deadlines">> {
  const divs = find(doc, "div");
  const blocks = divs.filter((e) => attr(e, "id").startsWith("block_hw"));
  const tabs = new Set(divs.map((e) => attr(e, "id")).filter((id) => id.startsWith("tablink_hw")));
  check(blocks.length > 0 && blocks.length === tabs.size);
  for (const block of blocks) {
    check(block.sourceCodeLocation?.endTag !== undefined);
    check(tabs.delete(attr(block, "id").replace("block_", "tablink_")));
  }
  const read = blocks.map((block) => readContest(block));
  const contests = Object.fromEntries(read.map(({ id, students }) => [id, students]));
  check(Object.keys(contests).length === blocks.length);
  const deadlines = Object.fromEntries(
    read.flatMap(({ id, deadline }) => (deadline === null ? [] : [[id, deadline]])),
  );
  return { contests, deadlines };
}
export function parsePage(group: string, html: string, headers: Headers): Group {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  for (const tag of ["html", "body"]) {
    check(only(find(doc, tag)).sourceCodeLocation?.endTag !== undefined);
  }
  const title = only(find(doc, "title"));
  check(content(title) === `Домашнее задание для группы ${group}`);
  const footer = only(find(doc, "footer"));
  check(footer.sourceCodeLocation?.endTag !== undefined);
  const { contests, deadlines } = parseContests(doc);
  return {
    etag: safeEtag(headers.get("etag")),
    retrieved_at: generatedAt(content(footer), headers.get("last-modified")),
    contests,
    deadlines,
  };
}
