import { type KeyboardEvent, type Ref, useEffect, useId, useImperativeHandle, useRef } from "react";

import { CheckIcon, ChevronIcon } from "./icons.tsx";
import { MENU_ROW, MENU_ROW_PICKED, MenuDialog, useMenuDialog } from "./menu-dialog.tsx";
import { findTyped, NOTHING_TYPED, typeOn } from "./type-ahead.ts";

type Props = {
  /** The look of the field itself. */
  readonly className: string;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly isDisabled: boolean;
  readonly isInvalid: boolean;
  readonly label: string;
  /** The visible label of the field. */
  readonly labelId: string;
  readonly onPick: (option: string) => void;
  readonly options: readonly string[];
  readonly placeholder: string;
  readonly ref?: Ref<Pick<HTMLElement, "focus">>;
  /** One of the options; "" shows the placeholder. */
  readonly value: string;
};

/** The option a key moves to; undefined for any other key. */
const moved = (key: string, at: number, count: number): number | undefined => {
  switch (key) {
    case "ArrowDown": {
      return Math.min(at + 1, count - 1);
    }
    case "ArrowUp": {
      return Math.max(at - 1, 0);
    }
    case "End": {
      return count - 1;
    }
    case "Home": {
      return 0;
    }
    default: {
      return undefined;
    }
  }
};

type TypeAhead = {
  readonly find: (key: string, now: number) => number;
  readonly reset: () => void;
};

/** Shared typed-prefix search for both the closed field and the open menu; resets on open and close. */
const useTypeAhead = (options: readonly string[], isOpen: boolean): TypeAhead => {
  const typedRef = useRef(NOTHING_TYPED);

  useEffect(() => {
    typedRef.current = NOTHING_TYPED;
  }, [isOpen]);

  return {
    find: (key: string, now: number): number => {
      typedRef.current = typeOn(typedRef.current, key, now);
      return findTyped(options, typedRef.current.text);
    },
    reset: () => {
      typedRef.current = NOTHING_TYPED;
    },
  };
};

const isModified = (event: KeyboardEvent): boolean =>
  event.ctrlKey || event.metaKey || event.altKey;

type Choice = {
  readonly onChoose: (option: string) => void;
  readonly onLeave: () => void;
  readonly options: readonly string[];
  readonly typeAhead: TypeAhead;
};

/** The keys of an open list: the arrows, Home and End, the typed text, Enter and the space bar. */
const listKeyHandler = ({
  onLeave,
  options,
  typeAhead,
}: Pick<Choice, "onLeave" | "options" | "typeAhead">) => {
  const target = (event: KeyboardEvent, at: number): number | undefined =>
    event.key.length === 1
      ? typeAhead.find(event.key, event.timeStamp)
      : moved(event.key, at, options.length);

  const onRowKey = (event: KeyboardEvent<HTMLElement>) => {
    // Any other key ends the search: the menu opened again starts a new one.
    if (event.key.length !== 1 || event.key === " ") {
      typeAhead.reset();
    }
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      // The row under the focus answers as to a click.
      rows[at]?.click();
      return;
    }
    const next = target(event, at);
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    rows[next]?.focus();
  };

  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Tab") {
      onLeave();
    } else if (!isModified(event)) {
      onRowKey(event);
    }
  };
};

type FieldKeyArgs = {
  readonly onPick: (option: string) => void;
  readonly open: () => void;
  readonly options: readonly string[];
  readonly typeAhead: TypeAhead;
};

/** Option matched by Home, End, or a typed letter on a closed select; undefined for other keys. */
const closedMatch = (
  event: KeyboardEvent,
  options: readonly string[],
  typeAhead: TypeAhead,
): string | undefined => {
  if (event.key === "Home" || event.key === "End") {
    typeAhead.reset();
    return event.key === "Home" ? options[0] : options.at(-1);
  }
  return event.key.length === 1 && event.key !== " "
    ? options[typeAhead.find(event.key, event.timeStamp)]
    : undefined;
};

const isOpenArrow = (event: KeyboardEvent): boolean =>
  !event.ctrlKey && !event.metaKey && (event.key === "ArrowDown" || event.key === "ArrowUp");

/** The keys of a closed native select: arrows (including Alt+arrows) open the menu; Home, End and text pick directly. */
const onFieldKey =
  ({ onPick, open, options, typeAhead }: FieldKeyArgs) =>
  (event: KeyboardEvent<HTMLButtonElement>) => {
    if (isOpenArrow(event)) {
      event.preventDefault();
      open();
      return;
    }
    if (isModified(event)) {
      return;
    }
    const isDirectKey =
      event.key === "Home" || event.key === "End" || (event.key.length === 1 && event.key !== " ");
    if (!isDirectKey) {
      return;
    }
    event.preventDefault();
    const hit = closedMatch(event, options, typeAhead);
    if (hit !== undefined) {
      onPick(hit);
    }
  };

const Options = ({
  label,
  onChoose,
  onLeave,
  options,
  typeAhead,
  value,
}: Choice & Pick<Props, "label" | "value">) => {
  const onKeyDown = listKeyHandler({ onLeave, options, typeAhead });
  const current = Math.max(options.indexOf(value), 0);
  return (
    <ul aria-label={label} className="py-1.5" onKeyDown={onKeyDown} role="listbox" tabIndex={-1}>
      {options.map((option, at) => (
        <li
          aria-selected={option === value}
          className={`cursor-pointer select-none ${MENU_ROW} ${option === value ? MENU_ROW_PICKED : ""}`}
          key={option}
          onClick={() => {
            onChoose(option);
          }}
          role="option"
          tabIndex={at === current ? 0 : -1}
        >
          <span className="min-w-0 flex-1">{option}</span>
          {option === value && <CheckIcon size={16} />}
        </li>
      ))}
    </ul>
  );
};

/** A field with a list of options in the site's own menu. */
export const Select = (props: Props) => {
  const { className, describedBy, id, isDisabled, isInvalid, label, labelId } = props;
  const { onPick, options, placeholder, ref, value } = props;
  const { buttonRef, close, dialogRef, isOpen, onClosed, open, pick, place } = useMenuDialog(
    "field",
    '[role="option"][tabindex="0"]',
  );
  const typeAhead = useTypeAhead(options, isOpen);
  const menuId = useId();
  useImperativeHandle(ref, () => ({
    focus: () => buttonRef.current?.focus(),
  }));
  return (
    <>
      <button
        aria-controls={menuId}
        aria-describedby={describedBy}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-invalid={isInvalid}
        aria-labelledby={labelId}
        aria-required="true"
        className={`flex cursor-pointer items-center justify-between gap-3 text-left disabled:cursor-default aria-expanded:border-muted/60 ${className} ${value === "" ? "text-faint" : "text-ink"}`}
        disabled={isDisabled}
        id={id}
        onBlur={typeAhead.reset}
        onClick={open}
        onKeyDown={onFieldKey({ onPick, open, options, typeAhead })}
        ref={buttonRef}
        role="combobox"
        type="button"
      >
        <span className="min-w-0 truncate">{value === "" ? placeholder : value}</span>
        <span className="shrink-0 rotate-90 text-muted">
          <ChevronIcon size={16} />
        </span>
      </button>
      <MenuDialog dialogRef={dialogRef} id={menuId} label={label} onClosed={onClosed} place={place}>
        <Options
          label={label}
          onChoose={(option) => {
            onPick(option);
            pick();
          }}
          onLeave={close}
          options={options}
          typeAhead={typeAhead}
          value={value}
        />
      </MenuDialog>
    </>
  );
};
