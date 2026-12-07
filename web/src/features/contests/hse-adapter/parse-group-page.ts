import type { AdapterContext } from "./adapter-contract.ts";

import { parseMoscowDeadline } from "./moscow-deadline.ts";
import { type HseContest, participantContestId, textOf } from "./parse-stream-page.ts";

type Student = AdapterContext["user"];
// Public schedules use surname and initials; keep both formats for exact comparison.
const studentLabels = ({ displayName, login }: Student): ReadonlySet<string> => {
  const name = displayName.trim().replaceAll(/\s+/gu, " ").toLowerCase();
  const [surname, given, patronymic = "-", ...rest] = name.split(" ");
  const labels = new Set([login.toLowerCase(), name]);
  if (surname !== undefined && given !== undefined && rest.length === 0) {
    labels.add(`${surname} ${given[0]}. ${patronymic[0]}.`);
  }
  return labels;
};

type Homework = HseContest & {
  readonly deadlineAt: null | number;
  readonly problemNumbers: null | readonly string[];
};

export type GroupPage = {
  readonly homeworks: readonly Homework[];
  readonly membership: "absent" | "ambiguous" | "unique";
  readonly partial?: true;
};

function problemNumbers(studentCell: Element): null | readonly string[] {
  const numbers: string[] = [];
  let cell = studentCell.nextElementSibling;
  while (cell !== null) {
    const number = textOf(cell);
    const marker = cell.nextElementSibling;
    if (!/^[1-9]\d*$/u.test(number) || marker?.classList.contains("dot") !== true) {
      return null;
    }
    numbers.push(number);
    cell = marker.nextElementSibling;
  }
  return numbers.length > 0 && new Set(numbers).size === numbers.length ? numbers : null;
}

function readHomework(main: Element, pageUrl: URL, match: Element | undefined): Homework | null {
  const contestIds = new Set(
    [...main.querySelectorAll("a[href]")].flatMap(
      (link) => participantContestId(link, pageUrl) ?? [],
    ),
  );
  const [contestId] = contestIds;
  const title = textOf(main.querySelector("h1"));
  if (contestId === undefined || title === "" || contestIds.size !== 1) {
    return null;
  }
  const heading = [...main.querySelectorAll("h2")].find(
    (element) => textOf(element) === "Крайний срок загрузки в систему",
  );
  const deadlineAt = parseMoscowDeadline(textOf(heading?.nextElementSibling));
  return {
    contestId,
    title,
    deadlineAt,
    problemNumbers: match === undefined ? null : problemNumbers(match),
  };
}

function homeworkTab(panel: Element | null, pageUrl: URL, labels: ReadonlySet<string>) {
  const main = panel?.querySelector(":scope > .main");
  const cells = [...(panel?.querySelectorAll(":scope > .schedule table td.student") ?? [])];
  if (main === null || main === undefined || cells.length === 0) {
    return null;
  }
  const matches = cells.filter((cell) => {
    const label = textOf(cell).toLowerCase();
    return label !== "" && labels.has(label);
  });
  const homework = readHomework(main, pageUrl, matches.length === 1 ? matches[0] : undefined);
  return homework === null ? null : { homework, matchCount: matches.length };
}

function readGroupTabs(document: Document, pageUrl: URL, labels: ReadonlySet<string>) {
  const tabs = new Set(
    [...document.querySelectorAll('a[href^="#hw"]')]
      .map((anchor) => anchor.getAttribute("href") ?? "")
      .filter((anchor) => /^#hw\d+$/u.test(anchor)),
  );
  return [...tabs].map((tab) =>
    homeworkTab(document.querySelector(`#block_${tab.slice(1)}`), pageUrl, labels),
  );
}

export function parseGroupPage(
  document: Document,
  pageUrl: URL,
  {
    user,
    canShowPartial = false,
  }: { readonly user?: Student; readonly canShowPartial?: boolean } = {},
): GroupPage | null {
  const labels = user === undefined ? new Set<string>() : studentLabels(user);
  const parsed = readGroupTabs(document, pageUrl, labels);
  const validTabs = parsed.filter((tab) => tab !== null);
  const isPartial = validTabs.length !== parsed.length;
  if (validTabs.length === 0 || (isPartial && !canShowPartial)) {
    return null;
  }
  const homeworks = validTabs.map(({ homework }) => homework);
  if (new Set(homeworks.map(({ contestId }) => contestId)).size !== homeworks.length) {
    return null;
  }
  const membership = groupMembership(validTabs);
  if (isPartial) {
    return membership === "unique" ? { homeworks, membership, partial: true } : null;
  }
  return { homeworks, membership };
}

function groupMembership(
  tabs: readonly { readonly matchCount: number }[],
): GroupPage["membership"] {
  if (tabs.some(({ matchCount }) => matchCount > 1)) {
    return "ambiguous";
  }
  return tabs.some(({ matchCount }) => matchCount === 1) ? "unique" : "absent";
}
