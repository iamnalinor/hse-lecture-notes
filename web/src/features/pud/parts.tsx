import type { ModuleSpan } from "#web/domain/pud.ts";

import { MODULES } from "#web/domain/curriculum.ts";
import { plural } from "#web/domain/text.ts";

export const credits = (n: number): string =>
  `${String(n)} ${plural(n, ["кредит", "кредита", "кредитов"])}`;

const CHIP =
  "inline-flex h-6 min-w-7 items-center justify-center rounded-[5px] text-footnote font-semibold tabular-nums sm:min-w-8";

const modulesLabel = ([first, last]: ModuleSpan): string =>
  first === last ? `Модуль ${String(first)}` : `Модули ${String(first)}–${String(last)}`;

/** Chips of the four modules, ejudge-style: the course's modules solid blue with their number, the rest blank grey. */
export const ModuleChips = ({ modules }: { readonly modules: ModuleSpan }) => (
  <span aria-label={modulesLabel(modules)} className="flex shrink-0 gap-[3px]" role="img">
    {MODULES.map((module) =>
      module >= modules[0] && module <= modules[1] ? (
        <span className={`${CHIP} bg-def text-paper`} key={module}>
          {String(module)}
        </span>
      ) : (
        <span className={`${CHIP} bg-rule/60`} key={module} />
      ),
    )}
  </span>
);
