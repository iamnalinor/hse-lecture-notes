import { type ComponentType, type ReactNode, useState } from "react";

import { MODULES } from "#web/domain/curriculum.ts";
import {
  formatWeight,
  type ModuleSpan,
  type PudFormula,
  type PudPage,
  type PudTeacher,
} from "#web/domain/pud.ts";
import { plural } from "#web/domain/text.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { ArrowUpRightIcon, PlusMinusIcon } from "#web/shared/ui/icons.tsx";

export const credits = (n: number): string =>
  `${String(n)} ${plural(n, ["кредит", "кредита", "кредитов"])}`;

const CHIP =
  "inline-flex h-6 min-w-7 items-center justify-center rounded-[5px] text-footnote font-semibold tabular-nums sm:min-w-8";

/** Chips of the four modules, ejudge-style: the course's modules solid blue with their number, the rest blank grey. */
export const ModuleChips = ({ modules }: { readonly modules: ModuleSpan }) => (
  <span
    aria-label={`Модули ${String(modules[0])}–${String(modules[1])}`}
    className="flex shrink-0 gap-[3px]"
    role="img"
  >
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

type Blockable = { blocking: boolean; threshold?: number | undefined };

export const blockingLabel = ({ blocking, threshold }: Blockable): string | undefined => {
  if (!blocking) {
    return undefined;
  }
  return threshold === undefined ? "блокирующий" : `блокирующий, порог ${formatWeight(threshold)}`;
};

/** «конец модуля 1, блокирующий»: when and whether it blocks, or nothing. */
export const detailsOf = (item: Blockable & { when?: string | undefined }): string | undefined => {
  const details = [item.when, blockingLabel(item)].filter((part) => part !== undefined);
  return details.length === 0 ? undefined : details.join(", ");
};

/** Disclosure with a plus that turns into a minus; the whole summary row is the hit area. */
export const Disclosure = ({
  children,
  isOpen = false,
  summary,
}: {
  readonly children: ReactNode;
  readonly isOpen?: boolean;
  readonly summary: ReactNode;
}) => (
  <details className="group/disclosure border-b border-rule" open={isOpen}>
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-body font-semibold text-ink transition-colors select-none hover:text-def [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">{summary}</span>
      <span className="grid size-7 shrink-0 place-items-center rounded-full border border-rule text-muted transition-colors group-hover/disclosure:border-def group-hover/disclosure:text-def">
        <PlusMinusIcon size={14} />
      </span>
    </summary>
    <div className="pb-5">{children}</div>
  </details>
);

export const FormulaTex = ({ formula }: { readonly formula: PudFormula }) => (
  <div className="overflow-x-auto overflow-y-hidden py-1 text-ink [&_.katex-display]:my-0">
    <TexMath display tex={formula.tex} />
  </div>
);

export const HeadAction = ({ page }: { readonly page: PudPage }) => (
  <a className={BUTTON_SECONDARY} href={page.card} rel="noreferrer" target="_blank">
    На страницу курса
    <ArrowUpRightIcon size={16} />
  </a>
);

/** «Бельдиев Иван Сергеевич» → «БИ». */
const initials = (name: string): string =>
  name
    .split(" ")
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("");

/** The teacher's photo from hse.ru over their initials: these stay when the photo does not load (offline). */
export const TeacherPhoto = ({
  className = "size-11 text-footnote",
  teacher,
}: {
  readonly className?: string;
  readonly teacher: PudTeacher;
}) => {
  const [isBroken, setIsBroken] = useState(false);
  return (
    <span
      aria-hidden="true"
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-wash font-semibold text-muted ${className}`}
    >
      {initials(teacher.name)}
      {teacher.photo !== undefined && !isBroken && (
        <img
          alt=""
          className="absolute inset-0 size-full object-cover"
          loading="lazy"
          onError={() => {
            setIsBroken(true);
          }}
          referrerPolicy="no-referrer"
          src={teacher.photo}
        />
      )}
    </span>
  );
};

/** The teachers of the course in a grid, each drawn by the title block's own `Item`. */
export const TeacherGrid = ({
  className,
  Item,
  teachers,
}: {
  readonly className: string;
  readonly Item: ComponentType<{ readonly teacher: PudTeacher }>;
  readonly teachers: readonly PudTeacher[];
}) => (
  <ul className={`grid ${className}`}>
    {teachers.map((teacher) => (
      <li className="min-w-0" key={teacher.name}>
        <Item teacher={teacher} />
      </li>
    ))}
  </ul>
);

export const TeacherLinks = ({ page }: { readonly page: PudPage }) => (
  <ul className="grid gap-x-6 gap-y-1.5 text-body sm:grid-cols-2">
    {page.teachers.map((teacher) => (
      <li key={teacher.name}>
        {teacher.url === undefined ? (
          teacher.name
        ) : (
          <a
            className="text-ink underline decoration-rule underline-offset-3 hover:decoration-current"
            href={teacher.url}
            rel="noreferrer"
            target="_blank"
          >
            {teacher.name}
          </a>
        )}
      </li>
    ))}
  </ul>
);

const BULLETS =
  "max-w-[68ch] list-disc space-y-2 pl-5 text-body text-pretty text-ink marker:text-faint";

type SectionProps = { readonly heading: string; readonly page: PudPage };

export const RulesSection = ({ heading, page }: SectionProps) =>
  page.rules.length > 0 && (
    <section aria-labelledby="rules">
      <h2 className={heading} id="rules">
        Как сдавать
      </h2>
      <RuleDisclosures page={page} />
    </section>
  );

export const ContentSection = ({ heading, page }: SectionProps) =>
  page.sections.length > 0 && (
    <section aria-labelledby="content">
      <h2 className={heading} id="content">
        Содержание
      </h2>
      <ContentDisclosures page={page} />
    </section>
  );

const RuleDisclosures = ({ page }: { readonly page: PudPage }) => (
  <div className="border-t border-rule">
    {page.rules.map((rule) => (
      <Disclosure key={rule.title} summary={rule.title}>
        <ul className={BULLETS}>
          {rule.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Disclosure>
    ))}
  </div>
);

const ContentDisclosures = ({ page }: { readonly page: PudPage }) => (
  <ol className="border-t border-rule">
    {page.sections.map((section, at) => {
      const title = (
        <span className="flex gap-3">
          <span className="w-6 shrink-0 text-right font-normal text-faint tabular-nums">
            {String(at + 1)}
          </span>
          {section.title}
        </span>
      );
      return (
        <li key={section.title}>
          {section.topics === undefined ? (
            <div className="border-b border-rule py-3 text-body font-semibold text-ink">
              {title}
            </div>
          ) : (
            <Disclosure summary={title}>
              <p className="max-w-[68ch] pl-9 text-body text-pretty text-muted">{section.topics}</p>
            </Disclosure>
          )}
        </li>
      );
    })}
  </ol>
);

export const NoteList = ({ notes }: { readonly notes: readonly string[] }) =>
  notes.length > 0 && (
    <ul className="mt-4 max-w-[68ch] space-y-1.5 text-subhead text-pretty text-muted">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
