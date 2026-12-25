import { type InputHTMLAttributes, useState } from "react";

import { type Student, tidyGroup, tidyName } from "#web/domain/grades.ts";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";

const Field = ({
  label,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { readonly label: string }) => (
  <label className="block">
    <span className="mb-1.5 block text-footnote text-muted">{label}</span>
    <input
      {...input}
      className="h-11 w-full rounded-lg border border-rule bg-card px-3.5 text-body text-ink transition-colors duration-200 placeholder:text-faint hover:border-muted/60"
      required
      spellCheck={false}
      type="text"
    />
  </label>
);

type Props = {
  readonly error: string | undefined;
  /** Back to the marks of the student shown before. */
  readonly onCancel: (() => void) | undefined;
  readonly onForget: (() => void) | undefined;
  readonly onSubmit: (student: Student) => void;
  readonly student: Student | undefined;
};

export const StudentForm = ({ error, onCancel, onForget, onSubmit, student }: Props) => {
  const [name, setName] = useState(student?.name ?? "");
  const [group, setGroup] = useState(student?.group ?? "");
  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ group: tidyGroup(group), name: tidyName(name) });
      }}
    >
      <Field
        autoComplete="off"
        label="Фамилия, имя и отчество"
        maxLength={200}
        onChange={(event) => {
          setName(event.target.value);
        }}
        placeholder="Иванов Иван Иванович"
        value={name}
      />
      <Field
        autoCapitalize="characters"
        autoComplete="off"
        label="Группа"
        maxLength={12}
        onChange={(event) => {
          setGroup(event.target.value);
        }}
        placeholder="БПИ261"
        value={group}
      />
      {error !== undefined && (
        <p className="text-subhead text-red" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <button className={BUTTON_PRIMARY} type="submit">
          Показать оценки
        </button>
        {onCancel !== undefined && (
          <button className={BUTTON_SECONDARY} onClick={onCancel} type="button">
            Отмена
          </button>
        )}
        {onForget !== undefined && (
          <button className={LINK_BUTTON} onClick={onForget} type="button">
            Забыть меня
          </button>
        )}
      </div>
    </form>
  );
};
