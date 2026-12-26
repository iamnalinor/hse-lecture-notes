import { type ReactNode, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";

import { useDocMeta } from "#web/api/queries.ts";
import { notFound, useCourse } from "#web/api/use-course.ts";
import {
  cheatsheetsId,
  generatorId,
  hasTabs,
  type PrepTab,
  questionLists,
  tabHash,
  tabOfHash,
  tabView,
} from "#web/domain/prep-tabs.ts";
import { cheatsheetDocs, prepGoal, prepName } from "#web/domain/preps.ts";
import { CourseDocument, Downloads } from "#web/shared/reader/course-document.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { SegmentedControl } from "#web/shared/ui/segmented-control.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";
import { useHasChanged } from "#web/shared/ui/use-has-changed.ts";

import { TicketGenerator } from "./tickets/generator.tsx";
import { QuestionList } from "./tickets/question-list.tsx";

const TABS = ["variants", "theory"] as const satisfies readonly PrepTab[];
const TAB_NAMES = { theory: "Теория", variants: "Генератор вариантов" } as const;

const TabSwitcher = ({ prepId, tab }: { readonly prepId: string; readonly tab: PrepTab }) => {
  const navigate = useNavigate();
  return (
    <div className="w-full sm:w-fit print:hidden">
      <SegmentedControl
        label="Раздел подготовки"
        onPick={(at) => {
          void navigate(
            { hash: tabHash(TABS[at] ?? "variants", prepId) },
            // Synchronous: as a transition, the switch would wait for the theory list to finish growing.
            { flushSync: true, preventScrollReset: true, replace: true },
          );
        }}
        options={TABS.map((name) => TAB_NAMES[name])}
        picked={TABS.indexOf(tab)}
      />
    </div>
  );
};

/** The open tab, and whether the theory has been opened: it is long, so it is not drawn before that. */
const useTabs = (prepId: string) => {
  const { toc } = useDocMeta(useCourse(useParams()["course"]).info.id, prepId);
  const { hash } = useLocation();
  // The prerendered page knows no hash: hydrate its first tab, then open the one in the address.
  const tab = tabOfHash(
    toc,
    prepId,
    useBrowserValue(() => hash, ""),
  );
  const [isTheorySeen, setIsTheorySeen] = useState(tab === "theory");
  if (tab === "theory" && !isTheorySeen) {
    setIsTheorySeen(true);
  }
  const isSwitched = useHasChanged(tab);
  const view = useMemo(
    () => (hasTabs(toc, prepId) ? { ...tabView(toc, prepId, tab), isSwitched } : undefined),
    [isSwitched, prepId, tab, toc],
  );
  return { isTheorySeen, tab, toc, view };
};

/**
A prep page (`content/prep/<course>/<prep>.md`): the generator, the materials and the facts of the event, and, in
the second tab, the official theory questions with answers. When the page has a bank (`<prep>-bank.yaml` → `bank`
in the catalog), the generator is mounted in the section `sec:<prep>:generator` and the list of a kind in
`sec:<prep>:all-<kind>`. The cheat sheets go to `sec:<prep>:cheatsheets`, or to the header of a page without that
section. A quiz has problem types instead; archived pages keep their older layouts.
*/
export const Component = () => {
  const { info, preps } = useCourse(useParams()["course"]);
  const id =
    useLocation()
      .pathname.split("/")
      .findLast((part) => part !== "") ?? "";
  const prep = preps.find((entry) => entry.id === id) ?? notFound();
  const name = prepName(prep.id, prep.quizNumber);
  useDocumentTitle(prep.title); // same title as the page shell (`spa-fallback.ts`)
  const hasBank = prep.bank === true;
  const { isTheorySeen, tab, toc, view } = useTabs(prep.id);
  const hasSheetSection = toc.some((item) => item.id === cheatsheetsId(prep.id));
  const slots = useMemo((): ReadonlyMap<string, ReactNode> => {
    const sheets: readonly [string, ReactNode][] = hasSheetSection
      ? [
          [
            cheatsheetsId(prep.id),
            <div className="mt-4 flex flex-wrap gap-2.5 print:hidden" key="cheatsheets">
              <Downloads course={info.id} docs={cheatsheetDocs(prep)} />
            </div>,
          ],
        ]
      : [];
    if (!hasBank) {
      return new Map(sheets);
    }
    const props = { course: info.id, prepId: prep.id };
    const lists = isTheorySeen ? [...questionLists(toc, prep.id)] : [];
    return new Map([
      ...sheets,
      [generatorId(prep.id), <TicketGenerator key="generator" {...props} />],
      ...lists.map(([section, kind]): [string, ReactNode] => [
        section,
        <QuestionList key={section} kind={kind} {...props} />,
      ]),
    ]);
  }, [hasBank, hasSheetSection, info.id, isTheorySeen, prep, toc]);

  return (
    <CourseDocument
      course={info.id}
      courseName={info.name}
      docId={prep.id}
      downloads={hasSheetSection ? [] : cheatsheetDocs(prep)}
      // Archived pages are long texts; the rest are a generator and lists, short enough without contents.
      hasContents={!hasBank || prep.archived === true}
      hasPdf={prep.pdf !== false}
      pageName={prepGoal(prep.id, prep.quizNumber)}
      slots={slots}
      switcher={view !== undefined && <TabSwitcher prepId={prep.id} tab={tab} />}
      tocCaption={name}
      variant="prep"
      view={view}
    />
  );
};
