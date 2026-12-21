import { useQuery } from "@tanstack/react-query";

import { pudIndexQuery } from "#web/api/queries.ts";
import { PUD_TITLE, splitPudIndex } from "#web/domain/pud.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { ListCards } from "./list-cards.tsx";
import { ListTable } from "./list-table.tsx";
import { useVariant, VariantSwitch } from "./variant-switch.tsx";

const VARIANTS = [
  { id: "a", label: "Таблица" },
  { id: "b", label: "Карточки" },
] as const;

export const Component = () => {
  const split = splitPudIndex(useQuery(pudIndexQuery).data ?? []);
  const variant = useVariant(VARIANTS);
  useDocumentTitle(PUD_TITLE);

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 pb-24 sm:px-8 lg:pt-12">
      <header className="mb-10">
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {PUD_TITLE}
        </h1>
        <p className="mt-3 max-w-[60ch] text-body text-pretty text-muted">
          Как считается оценка по курсам 1 курса ПИ ФКН: элементы контроля, веса, автоматы и
          содержание.
        </p>
      </header>
      {variant === "a" ? <ListTable split={split} /> : <ListCards split={split} />}
      <VariantSwitch variants={VARIANTS} />
    </div>
  );
};
