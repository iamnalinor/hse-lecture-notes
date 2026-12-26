import { onlineManager } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { GROUPS, type Student, tidyName } from "#web/domain/grades.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

const CONTROL =
  "h-11.5 w-full rounded-md border border-rule bg-card px-3.5 text-body transition-colors duration-150 hover:border-muted/60 disabled:opacity-60";

const Field = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <label className="block">
    <span className="mb-1.5 block text-footnote font-semibold text-muted">{label}</span>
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
        Выбери группу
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

/** Д76. Out of the flow, the spinner does not move the label; without `disabled` the button keeps the focus. */
const SubmitButton = ({ isPending }: { readonly isPending: boolean }) => (
  <button
    aria-busy={isPending}
    aria-disabled={isPending}
    className={`flex h-11.5 w-full items-center justify-center rounded-md text-subhead font-semibold transition-[background-color,color,transform] duration-200 ease-out motion-reduce:transition-none ${isPending ? "bg-rule text-muted" : "bg-ink text-paper hover:bg-ink/85 active:scale-[0.99]"}`}
    type="submit"
  >
    <span className="relative">
      {isPending && (
        <span className="absolute inset-y-0 right-full mr-2.5 flex items-center">
          <Spinner />
        </span>
      )}
      Показать оценки
    </span>
  </button>
);

type Props = {
  /** Shown before the first try: the remembered student is not in the sheets any more. */
  readonly error: string | undefined;
  readonly isFocused: boolean;
  /** Resolves when the marks are there; a rejection is shown under the button. */
  readonly onSubmit: (student: Student) => Promise<void>;
  /** What the fields start with. */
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

export const StudentForm = ({ error, isFocused, onSubmit, student }: Props) => {
  const [name, setName] = useState(student?.name ?? "");
  const [group, setGroup] = useState(student?.group ?? "");
  const { failure, isPending, submit } = useSubmission(onSubmit, error);
  const isOnline = useIsOnline();
  const errorId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isFocused) {
      nameRef.current?.focus();
    }
  }, [isFocused]);
  const message =
    isPending && !isOnline ? "Нет сети. Покажем оценки, когда она появится." : failure;
  return (
    <form
      aria-busy={isPending}
      aria-describedby={message === undefined ? undefined : errorId}
      className="relative space-y-5"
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
          // Spaces alone are not a name.
          pattern=".*\S.*"
          placeholder="Иванов Иван Иванович"
          readOnly={isPending}
          ref={nameRef}
          required
          spellCheck={false}
          type="text"
          value={name}
        />
      </Field>
      <Field label="Группа">
        <GroupSelect group={group} isDisabled={isPending} onPick={setGroup} />
      </Field>
      <div className="pt-1">
        <SubmitButton isPending={isPending} />
      </div>
      {message !== undefined && (
        // Out of the flow: the centred form must not move when the message comes and goes.
        <p
          className="absolute inset-x-0 top-full pt-4 text-subhead text-pretty text-red"
          id={errorId}
          role="alert"
        >
          {message}
        </p>
      )}
    </form>
  );
};
