import { useSearchParams } from "react-router";

import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { Calculator } from "./pud-calculator.tsx";
import { Blocks, Plan, Route, Textbook } from "./pud-drawings.tsx";

const DRAWINGS = [
  { drawing: <Plan />, id: "plan", label: "План" },
  { drawing: <Route />, id: "route", label: "Маршрут" },
  { drawing: <Blocks />, id: "blocks", label: "Кубики" },
  { drawing: <Textbook />, id: "astra", label: "Учебник (Астра)" },
  { drawing: <Calculator />, id: "neon", label: "Калькулятор (Неон)" },
] as const;

/** The drawing of the syllabus tile in the query (`?pud=route`). Temporary: the owner picks one of them. */
const useDrawing = () => {
  const [search] = useSearchParams();
  // The static page is drawn without a query, and hydration has to start from the same markup.
  const isHydrated = useBrowserValue(() => true, false);
  const wanted = isHydrated ? search.get("pud") : null;
  return DRAWINGS.find(({ id }) => id === wanted) ?? DRAWINGS[0];
};

export const PudDrawing = () => useDrawing().drawing;

export const PudSwitch = () => {
  const [, setSearch] = useSearchParams();
  const current = useDrawing();
  return (
    <div
      aria-label="Рисунок для ПУДов"
      className="mx-auto mt-5 flex w-fit max-w-full flex-wrap justify-center gap-1 rounded-3xl border border-rule bg-card p-1"
      role="group"
    >
      {DRAWINGS.map(({ id, label }) => (
        <button
          aria-pressed={id === current.id}
          className="min-h-9 rounded-full px-3 text-subhead font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
          key={id}
          onClick={() => {
            setSearch({ pud: id }, { preventScrollReset: true, replace: true });
          }}
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
};
