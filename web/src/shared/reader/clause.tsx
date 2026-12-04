import type { ReactNode } from "react";

type Props = {
  readonly children: ReactNode;
  readonly id: string | undefined;
  readonly number: string | undefined;
  readonly term: string | undefined;
};

/**
One numbered clause (`1.1`, `4.12`, `156`) or glossary term of an HSE legal document.
Carries `data-block-label` and `data-block-body` so anchor flash, chat hover previews and text quotes
work identically to lecture blocks.
*/
const clauseKind = (number: string | undefined, term: string | undefined): string | undefined => {
  if (number !== undefined && number !== "") {
    return number;
  }
  return term === undefined ? undefined : "term";
};

const clauseLabel = (id: string | undefined, number: string): string => {
  const appendix = /^app_(\d+)_/u.exec(id ?? "")?.[1];
  return appendix === undefined ? `Пункт ${number}` : `Пункт ${number}, приложение ${appendix}`;
};

export const Clause = ({ children, id, number, term }: Props) => {
  const label = number === undefined ? (term ?? "") : clauseLabel(id, number);
  const isNumbered = number !== undefined && number !== "";

  return (
    <div
      className={
        isNumbered
          ? "hse-clause hse-clause-numbered group/clause relative scroll-mt-20"
          : "hse-clause hse-clause-term group/clause relative scroll-mt-20"
      }
      data-block-label={label === "" ? undefined : label}
      data-clause={clauseKind(number, term)}
      data-subclause={isNumbered && number.split(".").length > 2 ? "" : undefined}
      id={id}
    >
      {isNumbered && id !== undefined && (
        <a
          aria-label={label}
          className="hse-clause-num text-subhead font-semibold text-muted tabular-nums no-underline hover:text-def focus-visible:text-def"
          href={`#${id}`}
        >
          {number}
        </a>
      )}
      <div className="hse-clause-body min-w-0" data-block-body="">
        {children}
      </div>
    </div>
  );
};
