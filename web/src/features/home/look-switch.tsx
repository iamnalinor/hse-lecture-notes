import { useSearchParams } from "react-router";

import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

const LOOKS = [
  { id: "plain", label: "Как было" },
  { id: "glow", label: "Блик" },
  { id: "mesh", label: "Перелив" },
  { id: "edge", label: "Кант" },
  { id: "scene", label: "Рисунок" },
] as const;

export type Look = (typeof LOOKS)[number]["id"];

const ROWS = [
  { id: "legal", initial: "scene", label: "Документы" },
  { id: "pud", initial: "scene", label: "ПУДы" },
  { id: "judge", initial: "scene", label: "Better Judge" },
  { id: "courses", initial: "scene", label: "Курсы" },
] as const satisfies readonly { id: string; initial: Look; label: string }[];

type Looks = Readonly<Record<(typeof ROWS)[number]["id"], Look>>;

/** The look of each home page block in the query (`?legal=glow`). Temporary: the owner picks one of them. */
export const useLooks = (): Looks => {
  const [search] = useSearchParams();
  // The static page is drawn without a query, and hydration has to start from the same markup.
  const isHydrated = useBrowserValue(() => true, false);
  const pick = ({ id, initial }: (typeof ROWS)[number]): Look => {
    const wanted = isHydrated ? search.get(id) : null;
    return LOOKS.find((look) => look.id === wanted)?.id ?? initial;
  };
  const [legal, pud, judge, courses] = ROWS;
  return { courses: pick(courses), judge: pick(judge), legal: pick(legal), pud: pick(pud) };
};

export const LookSwitch = ({ looks }: { readonly looks: Looks }) => {
  const [, setSearch] = useSearchParams();
  return (
    <details className="fixed bottom-4 left-4 z-40 max-w-[calc(100vw-2rem)] rounded-xl border border-rule bg-card/95 shadow-lg backdrop-blur-sm">
      <summary className="cursor-pointer px-4 py-2.5 text-subhead font-semibold text-ink select-none">
        Оформление блоков
      </summary>
      <div className="flex flex-col gap-1.5 px-3 pb-3">
        {ROWS.map((row) => (
          <div
            aria-label={row.label}
            className="flex flex-wrap items-center gap-x-1"
            key={row.id}
            role="group"
          >
            <span className="basis-full text-footnote text-muted">{row.label}</span>
            {LOOKS.map((look) => (
              <button
                aria-pressed={looks[row.id] === look.id}
                className="min-h-8 rounded-full px-2 text-footnote font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
                key={look.id}
                onClick={() => {
                  setSearch(
                    (search) => {
                      search.set(row.id, look.id);
                      return search;
                    },
                    { preventScrollReset: true, replace: true },
                  );
                }}
                type="button"
              >
                {look.label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
};
