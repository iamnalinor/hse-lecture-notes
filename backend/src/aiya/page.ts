import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";

export type Status = "AC" | "DQ" | "OK" | "RJ" | null;
type Problems = Record<string, Status>;
type Students = Record<string, Problems>;
export type Group = {
  etag: null | string;
  retrieved_at: number;
  contests: Record<string, Students>;
};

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
function moscowTime(date: RegExpExecArray) {
  const month = months.indexOf((date[2] ?? "").toLowerCase());
  const day = Number(date[1]);
  const hour = Number(date[4]);
  const minute = Number(date[5]);
  const local = Date.UTC(Number(date[3]), month, day, hour, minute);
  check(month !== -1 && hour < 24 && minute < 60 && new Date(local).getUTCDate() === day);
  return local - 3 * 3_600_000;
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
  const icon = src.replace(/_\d+(?=\.svg$)/u, "");
  const code = /^\/img\/(ac|ok|rj|dq)\.svg$/u.exec(icon)?.[1]?.toUpperCase();
  if (code !== "AC" && code !== "OK" && code !== "RJ" && code !== "DQ") {
    throw new UnknownStatus();
  }
  return code;
}

function rowData(row: Tree.Element): [string, Problems] {
  const [student, ...cells] = children(row);
  check(
    student !== undefined &&
      attr(student, "class") === "student" &&
      cells.length > 0 &&
      cells.length % 2 === 0,
  );
  const name = content(student).toLowerCase();
  check(name.length > 0 && !name.includes("�"));
  const problems: Problems = {};
  for (let i = 0; i < cells.length; i += 2) {
    const label = cells[i];
    const dot = cells[i + 1];
    check(
      label !== undefined && dot !== undefined && label.tagName === "td" && dot.tagName === "td",
    );
    const number = content(label);
    check(/^[1-9]\d{0,8}$/u.test(number) && !Object.hasOwn(problems, number));
    problems[number] = status(dot);
  }
  return [name, problems];
}

function readContest(block: Tree.Element): [string, Students] {
  const ids = find(block, "a")
    .map((a) =>
      new URL(attr(a, "href"), "https://contest.solutions").searchParams.get("contest_id"),
    )
    .filter((id) => id !== null);
  const id = ids[0];
  check(ids.length === 1 && id !== undefined && /^[1-9]\d{0,8}$/u.test(id));
  const table = only(find(block, "table"));
  const rows = find(table, "tr");
  check(rows.length > 0 && table.sourceCodeLocation?.endTag !== undefined);
  const entries = rows.map((row) => rowData(row));
  entries.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  const students = Object.fromEntries(entries);
  check(Object.keys(students).length === rows.length);
  return [id, students];
}

function parseContests(doc: Tree.Document) {
  const divs = find(doc, "div");
  const blocks = divs.filter((e) => attr(e, "id").startsWith("block_hw"));
  const tabs = new Set(divs.map((e) => attr(e, "id")).filter((id) => id.startsWith("tablink_hw")));
  check(blocks.length > 0 && blocks.length === tabs.size);
  for (const block of blocks) {
    check(block.sourceCodeLocation?.endTag !== undefined);
    check(tabs.delete(attr(block, "id").replace("block_", "tablink_")));
  }
  const contests = Object.fromEntries(blocks.map((block) => readContest(block)));
  check(Object.keys(contests).length === blocks.length);
  return contests;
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
  const contests = parseContests(doc);
  return {
    etag: headers.get("etag"),
    retrieved_at: generatedAt(content(footer), headers.get("last-modified")),
    contests,
  };
}
