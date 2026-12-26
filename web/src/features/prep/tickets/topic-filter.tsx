import { type ReactNode, useId, useState } from "react";

import type { TicketBank } from "#web/domain/schemas.ts";

import { TexText } from "#web/shared/reader/tex-text.tsx";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";

type Group = TicketBank["topicGroups"][number];

type Props = {
  /** The button of the generator, at the right end of the row. */
  readonly children: ReactNode;
  readonly groups: readonly Group[];
  /** Topics a set can come from, in page order. */
  readonly topics: readonly string[];
  /** Section titles by topic id (may hold `$…$`). */
  readonly names: Readonly<Record<string, string>>;
  readonly chosen: ReadonlySet<string>;
  readonly onChange: (chosen: ReadonlySet<string>) => void;
};

const CHIP =
  "cursor-pointer rounded-full border px-2.5 py-0.5 text-left text-footnote pointer-coarse:py-1.5";
const BULK =
  "cursor-pointer px-2.5 py-0.5 text-footnote font-semibold text-ink hover:bg-wash disabled:cursor-default disabled:text-faint disabled:hover:bg-transparent pointer-coarse:py-1.5";

const summary = (chosen: number, total: number): string =>
  chosen === total ? `все ${String(total)}` : `${String(chosen)} из ${String(total)}`;

type BulkProps = {
  readonly chosen: number;
  readonly topics: readonly string[];
  readonly onChange: (chosen: ReadonlySet<string>) => void;
};

const BulkButtons = ({ chosen, onChange, topics }: BulkProps) => (
  <span className="inline-flex divide-x divide-rule overflow-hidden rounded-full border border-rule bg-card">
    <button
      className={BULK}
      disabled={chosen === topics.length}
      onClick={() => {
        onChange(new Set(topics));
      }}
      type="button"
    >
      Выбрать все
    </button>
    <button
      className={BULK}
      disabled={chosen === 0}
      onClick={() => {
        onChange(new Set());
      }}
      type="button"
    >
      Сбросить все
    </button>
  </span>
);

type ChipProps = {
  readonly children: ReactNode;
  readonly onToggle: () => void;
  readonly state: "mixed" | boolean;
};

const Chip = ({ children, onToggle, state }: ChipProps) => (
  <button
    aria-pressed={state}
    className={`${CHIP} ${state === false ? "border-rule bg-card text-muted line-through decoration-muted/50" : "border-ink/40 bg-wash text-ink"}`}
    onClick={onToggle}
    type="button"
  >
    {children}
  </button>
);

type GroupProps = Pick<Props, "chosen" | "onChange"> & { readonly group: Group };

/** Turns a whole group on or off; a part of it is shown as «2 из 6». */
const GroupChip = ({ chosen, group, onChange }: GroupProps) => {
  const count = group.topics.filter((topic) => chosen.has(topic)).length;
  const isAll = count === group.topics.length;
  return (
    <Chip
      onToggle={() => {
        const rest = [...chosen].filter((topic) => !group.topics.includes(topic));
        onChange(new Set(isAll ? rest : [...rest, ...group.topics]));
      }}
      state={isAll || (count > 0 && "mixed")}
    >
      {group.title}
      {count > 0 && !isAll && (
        <>
          {" "}
          <span className="text-muted tabular-nums">
            {count} из {group.topics.length}
          </span>
        </>
      )}
    </Chip>
  );
};

const toggled = (chosen: ReadonlySet<string>, topic: string): ReadonlySet<string> => {
  const next = new Set(chosen);
  if (!next.delete(topic)) {
    next.add(topic);
  }
  return next;
};

/** The groups in one row with the button of the generator; the topics themselves are folded under them. */
export const TopicFilter = ({ children, chosen, groups, names, onChange, topics }: Props) => {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const listed = groups
    .map(({ title, topics: inGroup }) => ({
      title,
      topics: inGroup.filter((topic) => topics.includes(topic)),
    }))
    .filter((group) => group.topics.length > 0);
  const sections = listed.length > 0 ? listed : [{ title: "", topics }];
  return (
    <>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3 sm:flex-nowrap">
        {topics.length > 1 && (
          <div
            aria-label="Темы для генерации"
            className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1.5 sm:min-h-11 sm:basis-0"
            role="group"
          >
            {listed.map((group) => (
              <GroupChip chosen={chosen} group={group} key={group.title} onChange={onChange} />
            ))}
            <button
              aria-controls={panelId}
              aria-expanded={isOpen}
              className="inline-flex cursor-pointer items-center gap-1 px-1.5 py-0.5 text-footnote font-semibold text-muted hover:text-ink pointer-coarse:py-1.5"
              onClick={() => {
                setIsOpen(!isOpen);
              }}
              type="button"
            >
              {listed.length > 0 ? "По темам" : `Темы: ${summary(chosen.size, topics.length)}`}
              <span className={isOpen ? "-rotate-90" : "rotate-90"}>
                <ChevronIcon size={14} />
              </span>
            </button>
          </div>
        )}
        <div className="ml-auto shrink-0 max-sm:w-full">{children}</div>
      </div>
      <div className="mt-4 border-t border-rule pt-4" hidden={!isOpen} id={panelId}>
        <BulkButtons chosen={chosen.size} onChange={onChange} topics={topics} />
        {sections.map(({ title, topics: inSection }) => (
          <div className="mt-3" key={title}>
            {title !== "" && <div className="mb-1.5 text-footnote font-semibold">{title}</div>}
            <div className="flex flex-wrap gap-1.5">
              {inSection.map((topic) => (
                <Chip
                  key={topic}
                  onToggle={() => {
                    onChange(toggled(chosen, topic));
                  }}
                  state={chosen.has(topic)}
                >
                  <TexText text={names[topic] ?? topic} />
                </Chip>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
};
