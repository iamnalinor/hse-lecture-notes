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

type Choice = {
  readonly isOpen: boolean;
  readonly onChoose: (option: string) => void;
  readonly onLeave: () => void;
  readonly options: readonly string[];
};

/** The keys of a native list: the arrows, Home and End, the typed text, Enter and the space bar. */
const useListKeys = ({
  isOpen,
  onLeave,
  options,
}: Pick<Choice, "isOpen" | "onLeave" | "options">) => {
  const typedRef = useRef(NOTHING_TYPED);

  useEffect(() => {
    if (!isOpen) {
      typedRef.current = NOTHING_TYPED;
    }
  }, [isOpen]);

  const target = (event: KeyboardEvent, at: number): number | undefined => {
    if (event.key.length !== 1) {
      return moved(event.key, at, options.length);
    }
    typedRef.current = typeOn(typedRef.current, event.key, event.timeStamp);
    return findTyped(options, typedRef.current.text);
  };

  const onRowKey = (event: KeyboardEvent<HTMLElement>) => {
    // Any other key ends the search: the menu opened again starts a new one.
    if (event.key.length !== 1 || event.key === " ") {
      typedRef.current = NOTHING_TYPED;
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
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      onRowKey(event);
    }
  };
};

const Options = ({
  isOpen,
  label,
  onChoose,
  onLeave,
  options,
  value,
}: Choice & Pick<Props, "label" | "value">) => {
  const onKeyDown = useListKeys({ isOpen, onLeave, options });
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
        aria-haspopup="listbox"
        aria-invalid={isInvalid}
        aria-labelledby={labelId}
        aria-required="true"
        className={`flex cursor-pointer items-center justify-between gap-3 text-left disabled:cursor-default aria-expanded:border-muted/60 ${className} ${value === "" ? "text-faint" : "text-ink"}`}
        disabled={isDisabled}
        id={id}
        onClick={open}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
            return;
          }
          event.preventDefault();
          open();
        }}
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
          isOpen={isOpen}
          label={label}
          onChoose={(option) => {
            onPick(option);
            pick();
          }}
          onLeave={close}
          options={options}
          value={value}
        />
      </MenuDialog>
    </>
  );
};
