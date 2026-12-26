import { onlineManager } from "@tanstack/react-query";
import { type ReactNode, useId, useState, useSyncExternalStore } from "react";

import { GROUPS, type Student, tidyName } from "#web/domain/grades.ts";
import { LINK_BUTTON } from "#web/shared/ui/button.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

const CONTROL =
  "h-12 w-full rounded-lg border border-rule bg-card px-3.5 text-body transition-colors duration-150 hover:border-muted/60 disabled:opacity-60";

const Field = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <label className="block">
    <span className="mb-1.5 block text-subhead text-muted">{label}</span>
    {children}
  </label>
);

/** A native list: on a phone it opens the system wheel. A remembered group off the list still works. */
const GroupSelect = ({
  group,
  isDisabled,
  onPick,
}: {
  readonly group: string;
  readonly isDisabled: boolean;
  readonly onPick: (group: string) => void;
}) => (
  <span className="relative block">
    <select
      className={`${CONTROL} cursor-pointer appearance-none pr-10 ${group === "" ? "text-faint" : "text-ink"}`}
      disabled={isDisabled}
      onChange={(event) => {
        onPick(event.target.value);
      }}
      required
      value={group}
    >
      <option disabled value="">
        БПИ26…
      </option>
      {(group === "" || GROUPS.includes(group) ? GROUPS : [...GROUPS, group]).map((item) => (
        <option className="text-ink" key={item} value={item}>
          {item}
        </option>
      ))}
    </select>
    <span className="pointer-events-none absolute inset-y-0 right-3.5 flex rotate-90 items-center text-muted">
      <ChevronIcon size={16} />
    </span>
  </span>
);

const useIsOnline = (): boolean =>
  useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );

/** The button is the loading state: it changes colour in place, so nothing under it moves. */
const SubmitButton = ({ isPending }: { readonly isPending: boolean }) => (
  <button
    aria-disabled={isPending}
    className={`relative flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg text-body font-semibold transition-[background-color,transform] duration-250 ease-out motion-reduce:transition-none ${isPending ? "cursor-progress bg-def text-paper" : "bg-ink text-paper hover:bg-ink/85 active:scale-[0.99]"}`}
    type="submit"
  >
    {isPending && <Spinner />}
    {isPending ? "Ищем оценки" : "Показать оценки"}
  </button>
);

type Props = {
  /** Shown before the first try: the remembered student is not in the sheets any more. */
  readonly error: string | undefined;
  /** Back to the marks of the student shown before. */
  readonly onCancel: (() => void) | undefined;
  readonly onForget: (() => void) | undefined;
  /** Resolves when the marks are there; a rejection is shown under the button. */
  readonly onSubmit: (student: Student) => Promise<void>;
  readonly student: Student | undefined;
};

type Submission = {
  readonly failure: string | undefined;
  readonly isPending: boolean;
  readonly submit: (student: Student) => Promise<void>;
};

/** One request at a time; its failure stays until the next try. */
const useSubmission = (
  onSubmit: Props["onSubmit"],
  initialFailure: string | undefined,
): Submission => {
  const [isPending, setIsPending] = useState(false);
  const [failure, setFailure] = useState(initialFailure);
  const submit = async (student: Student) => {
    if (isPending) {
      return;
    }
    setIsPending(true);
    setFailure(undefined);
    try {
      await onSubmit(student);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setIsPending(false);
    }
  };
  return { failure, isPending, submit };
};

const Actions = ({ onCancel, onForget }: Pick<Props, "onCancel" | "onForget">) =>
  (onCancel !== undefined || onForget !== undefined) && (
    <div className="flex items-center justify-between gap-4 pt-1">
      {onCancel !== undefined && (
        <button className={LINK_BUTTON} onClick={onCancel} type="button">
          Отмена
        </button>
      )}
      {onForget !== undefined && (
        <button className={LINK_BUTTON} onClick={onForget} type="button">
          Забыть меня
        </button>
      )}
    </div>
  );

export const StudentForm = ({ error, onCancel, onForget, onSubmit, student }: Props) => {
  const [name, setName] = useState(student?.name ?? "");
  const [group, setGroup] = useState(student?.group ?? "");
  const { failure, isPending, submit } = useSubmission(onSubmit, error);
  const isOnline = useIsOnline();
  const errorId = useId();
  const message =
    isPending && !isOnline ? "Нет сети. Покажем оценки, когда она появится." : failure;
  return (
    <form
      aria-busy={isPending}
      aria-describedby={message === undefined ? undefined : errorId}
      className="max-w-sm space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit({ group, name: tidyName(name) });
      }}
    >
      <Field label="Фамилия, имя и отчество">
        <input
          autoComplete="off"
          className={`${CONTROL} text-ink placeholder:text-faint`}
          maxLength={200}
          onChange={(event) => {
            setName(event.target.value);
          }}
          placeholder="Иванов Иван Иванович"
          readOnly={isPending}
          required
          spellCheck={false}
          type="text"
          value={name}
        />
      </Field>
      <Field label="Группа">
        <GroupSelect group={group} isDisabled={isPending} onPick={setGroup} />
      </Field>
      <div className="pt-2">
        <SubmitButton isPending={isPending} />
      </div>
      {message !== undefined && (
        <p className="text-subhead text-pretty text-red" id={errorId} role="alert">
          {message}
        </p>
      )}
      <Actions onCancel={onCancel} onForget={onForget} />
    </form>
  );
};
