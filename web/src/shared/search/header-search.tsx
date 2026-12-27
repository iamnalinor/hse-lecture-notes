import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { canAutoDownload, isDesktopDevice } from "#web/domain/connection.ts";
import { hitPath, type SearchHit } from "#web/domain/search.ts";
import { currentConnection } from "#web/shared/offline/background-download.ts";
import { isTyping } from "#web/shared/ui/is-typing.ts";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";
import { useIsMatching } from "#web/shared/ui/use-is-matching.ts";

import { resultId } from "./result-id.ts";
import { PhoneFold, Popover, SearchField, SearchPanel } from "./search-parts.tsx";
import {
  FIRST_HITS,
  FOLDED,
  initialState,
  putQuery,
  QUERY_PARAM,
  type SearchState,
  useQueryInAddress,
} from "./search-state.ts";
import { useHits } from "./use-hits.ts";

/** ⌘K / Ctrl+K anywhere, «/» outside of text fields. By key position: the Russian layout too. */
const isShortcut = (event: KeyboardEvent): boolean => {
  if (event.metaKey || event.ctrlKey) {
    return event.code === "KeyK";
  }
  const isSlash = event.key === "/" || (event.code === "Slash" && !event.shiftKey);
  return isSlash && !event.altKey && !isTyping(event.target);
};

/**
A letter or digit typed with no field in focus starts a search: focus moves to the field during
keydown, so the browser puts the character there. Space keeps scrolling the page.
*/
const isTypeToSearch = (event: KeyboardEvent): boolean =>
  event.key.length === 1 &&
  event.key.trim() !== "" &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.isComposing &&
  !isTyping(event.target);

/** Fold only when the logo, full chat and theme buttons leave too little room for a field. */
const PHONE_QUERY = "(width < 21rem)";

const step = (active: number, delta: number, count: number): number =>
  count === 0 ? 0 : (active + delta + count) % count;

/** ⌘K, Ctrl+K, «/» and plain typing focus the field; a press outside folds the panel. */
const useGlobalKeys = (
  boxRef: React.RefObject<HTMLDivElement | null>,
  fieldRef: React.RefObject<HTMLInputElement | null>,
  onOutside: () => void,
): void => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isShortcut(event)) {
        event.preventDefault();
        fieldRef.current?.focus();
        return;
      }
      if (isTypeToSearch(event) && !event.defaultPrevented) {
        fieldRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && boxRef.current?.contains(event.target) !== true) {
        onOutside();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [boxRef, fieldRef, onOutside]);
};

/** Fetched quietly a few seconds after load on Wi-Fi, so the first query answers at once. */
const PREFETCH_DELAY_MS = 3000;

const usePrefetchWhenFree = (setState: React.Dispatch<React.SetStateAction<SearchState>>): void => {
  useEffect(() => {
    if (!canAutoDownload(currentConnection(), { isDesktop: isDesktopDevice() })) {
      return;
    }
    const want = (): void => {
      setState((old) => (old.isWanted ? old : { ...old, isWanted: true }));
    };
    const timer = setTimeout(want, PREFETCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [setState]);
};

type Refs = {
  readonly field: React.RefObject<HTMLInputElement | null>;
  readonly magnifier: React.RefObject<HTMLButtonElement | null>;
};

const useFolding = (
  setState: React.Dispatch<React.SetStateAction<SearchState>>,
  refs: Refs,
  isOpen: boolean,
) => {
  const { field, magnifier } = refs;
  // the magnifier is `hidden` while the panel is open: it takes the focus once the fold is drawn
  const pendingRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (isOpen || pendingRef.current === null) {
      return;
    }

    pendingRef.current.focus();
    pendingRef.current = null;
  }, [isOpen]);
  const fold = useCallback((): void => {
    putQuery("");
    setState((old) => ({ ...FOLDED, isWanted: old.isWanted }));
    field.current?.blur();
  }, [field, setState]);
  /** Folds without dropping the focus on `<body>`. */
  const dismiss = useCallback(
    (isToMagnifier: boolean): void => {
      putQuery("");
      setState((old) => ({ ...FOLDED, isWanted: old.isWanted }));
      const target = (isToMagnifier ? magnifier : field).current;
      target?.focus();
      pendingRef.current = isToMagnifier ? target : null;
    },
    [field, magnifier, setState],
  );
  const close = useCallback((): void => {
    putQuery("");
    setState((old) => ({ ...old, isOpen: false }));
  }, [setState]);
  return { close, dismiss, fold };
};

/** Arrows walk the hits, Enter opens the active one. */
const useFieldKeys = (
  {
    active,
    hits,
    shown,
  }: { readonly active: number; readonly hits: readonly SearchHit[]; readonly shown: number },
  setState: React.Dispatch<React.SetStateAction<SearchState>>,
  fold: () => void,
) => {
  const navigate = useNavigate();
  return (event: React.KeyboardEvent): void => {
    const delta = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const hit = hits[active];
    if (hit !== undefined && event.key === "Enter") {
      event.preventDefault();
      fold();
      void navigate(hitPath(hit));
    } else if (delta !== undefined) {
      event.preventDefault();
      const next = step(active, delta, shown);
      setState((old) => ({ ...old, active: next }));
      document.querySelector(`#${resultId(next)}`)?.scrollIntoView({ block: "nearest" });
    }
  };
};

/** Tab out of the search folds the panel; Esc from any of its controls dismisses it. */
const boxHandlers = (close: () => void, dismiss: () => void) => ({
  onBlur: (event: React.FocusEvent): void => {
    // a click on a plain spot of the panel has no target: that is not leaving the search
    const to = event.relatedTarget;
    if (to instanceof Node && !event.currentTarget.contains(to)) {
      close();
    }
  },
  onKeyDown: (event: React.KeyboardEvent): void => {
    if (event.key !== "Escape") {
      return;
    }

    event.preventDefault();
    dismiss();
  },
});

const useEntryIntent = (
  setState: React.Dispatch<React.SetStateAction<SearchState>>,
  isReady: boolean,
): void => {
  useLayoutEffect(() => {
    if (!isReady) {
      return;
    }
    const restore = (query: string | undefined): void => {
      setState((old) => ({ ...old, query: query ?? old.query, isOpen: true, isWanted: true }));
    };
    globalThis.dispatchEvent(new CustomEvent("reader-ready", { detail: restore }));
  }, [setState, isReady]);
};

type BoxProps = { readonly initialSearch: string; readonly isReady: boolean };

const SearchBox = ({ initialSearch, isReady }: BoxProps) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const magnifierRef = useRef<HTMLButtonElement>(null);
  const isPhone = useIsMatching(PHONE_QUERY);
  const [state, setState] = useState(() => initialState(initialSearch));
  const { hits, status, stale } = useHits(state.query, state.isWanted);
  const shown = Math.min(hits.length, state.limit);
  const { close, dismiss, fold } = useFolding(
    setState,
    { field: fieldRef, magnifier: magnifierRef },
    state.isOpen,
  );
  useEntryIntent(setState, isReady);
  useGlobalKeys(boxRef, fieldRef, close);
  usePrefetchWhenFree(setState);
  useQueryInAddress(state, setState);
  const selectable = stale ? [] : hits;
  const onKeyDown = useFieldKeys({ active: state.active, hits: selectable, shown }, setState, fold);

  return (
    <div
      className="min-w-0 flex-1 md:flex-initial lg:relative"
      {...boxHandlers(close, () => {
        dismiss(isPhone);
      })}
      ref={boxRef}
    >
      <PhoneFold
        isOpen={state.isOpen}
        magnifierRef={magnifierRef}
        onCancel={() => {
          dismiss(true);
        }}
        onOpen={() => fieldRef.current?.focus()}
      >
        <div className="min-w-0 flex-1">
          <SearchField
            active={state.active}
            fieldRef={fieldRef}
            hasPanel={state.isOpen && state.query.trim() !== "" && !stale && shown > 0}
            isTabbable={!isPhone || state.isOpen}
            onClear={() => {
              setState((old) => ({ ...old, active: 0, limit: FIRST_HITS, query: "" }));
              fieldRef.current?.focus();
            }}
            onFocus={() => {
              setState((old) => ({ ...old, isOpen: true, isWanted: true }));
            }}
            onKeyDown={onKeyDown}
            onQuery={(query) => {
              setState((old) => ({ ...old, active: 0, isOpen: true, limit: FIRST_HITS, query }));
            }}
            query={state.query}
          />
        </div>
        <Popover isOpen={state.isOpen && state.query.trim() !== ""}>
          <SearchPanel
            active={state.active}
            hits={hits}
            limit={state.limit}
            onHover={(active) => {
              setState((old) => ({ ...old, active }));
            }}
            onMore={() => {
              setState((old) => ({ ...old, limit: hits.length }));
            }}
            onPick={fold}
            query={state.query}
            stale={stale}
            status={status}
          />
        </Popover>
      </PhoneFold>
    </div>
  );
};

/** A shared search URL opens after the static header has hydrated. */
export const HeaderSearch = () => {
  const { search } = useLocation();
  const [entry] = useState(() => (new URLSearchParams(search).has(QUERY_PARAM) ? search : ""));
  const initialSearch = useBrowserValue(() => entry, "");
  return (
    <SearchBox
      initialSearch={initialSearch}
      isReady={initialSearch === entry}
      key={initialSearch}
    />
  );
};
