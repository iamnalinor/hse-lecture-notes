import { onlineManager } from "@tanstack/react-query";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { GROUPS, type Student, tidyName } from "#web/domain/grades.ts";
import { Select } from "#web/shared/ui/select.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

const CONTROL =
  "h-11.5 w-full rounded-md border border-rule bg-card px-3.5 text-body transition-colors duration-150 hover:border-muted/60 disabled:opacity-60";

const LABEL = "mb-1.5 block text-footnote font-semibold text-muted";

const Field = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <label className="block">
    <span className={LABEL}>{label}</span>
    {children}
  </label>
);

type GroupProps = {
  /** The message about the group, when it is missed. */
  readonly errorId: string | undefined;
  readonly group: string;
  readonly isDisabled: boolean;
  readonly onPick: (group: string) => void;
  readonly ref: Ref<Pick<HTMLElement, "focus">>;
};

const GroupField = ({ errorId, group, isDisabled, onPick, ref }: GroupProps) => {
  const fieldId = useId();
  const labelId = useId();
  return (
    <div>
      <label className={LABEL} htmlFor={fieldId} id={labelId}>
        Группа
      </label>
      <Select
        className={CONTROL}
        describedBy={errorId}
        id={fieldId}
        isDisabled={isDisabled}
        isInvalid={errorId !== undefined}
        label="Группа"
        labelId={labelId}
        onPick={onPick}
        // A remembered group off the list still works.
        options={group === "" || GROUPS.includes(group) ? GROUPS : [...GROUPS, group]}
        placeholder="Выбери группу"
        ref={ref}
        value={group}
      />
    </div>
  );
};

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

/** The browser checks only the name: the list of groups is not a form control for it. */
const useGroup = (initial: string) => {
  const [group, setGroup] = useState(initial);
  const [isMissed, setIsMissed] = useState(false);
  const fieldRef = useRef<Pick<HTMLElement, "focus">>(null);
  const pick = (picked: string) => {
    setGroup(picked);
    setIsMissed(false);
  };
  /** Asks for the group when it is missed. */
  const hasGroup = (): boolean => {
    if (group === "") {
      setIsMissed(true);
      fieldRef.current?.focus();
    }
    return group !== "";
  };
  return { fieldRef, group, hasGroup, isMissed, pick };
};

/** What stands under the button. */
const formMessage = (
  isWaitingForNetwork: boolean,
  isGroupMissed: boolean,
  failure: string | undefined,
): string | undefined => {
  if (isWaitingForNetwork) {
    return "Нет сети. Покажем оценки, когда она появится.";
  }
  return isGroupMissed ? "Выбери группу." : failure;
};

export const StudentForm = ({ error, isFocused, onSubmit, student }: Props) => {
  const [name, setName] = useState(student?.name ?? "");
  const { fieldRef, group, hasGroup, isMissed, pick } = useGroup(student?.group ?? "");
  const { failure, isPending, submit } = useSubmission(onSubmit, error);
  const isOnline = useIsOnline();
  const errorId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isFocused) {
      nameRef.current?.focus();
    }
  }, [isFocused]);
  const message = formMessage(isPending && !isOnline, isMissed, failure);
  return (
    <form
      aria-busy={isPending}
      aria-describedby={message === undefined ? undefined : errorId}
      className="relative grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasGroup()) {
          void submit({ group, name: tidyName(name) });
        }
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
      <GroupField
        errorId={isMissed ? errorId : undefined}
        group={group}
        isDisabled={isPending}
        onPick={pick}
        ref={fieldRef}
      />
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
