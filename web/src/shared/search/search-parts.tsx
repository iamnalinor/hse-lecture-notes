import { lazy, Suspense, useState } from "react";

import type { SearchHit } from "#web/domain/search.ts";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { failureDetail } from "#web/domain/failure.ts";
import { SparklesIcon } from "#web/shared/chat/icons.tsx";
import { askInNewChat } from "#web/shared/chat/launch.ts";
import { reloadSite } from "#web/shared/offline/site-reload.ts";
import { FailureBoundary } from "#web/shared/ui/failure-boundary.tsx";
import { CloseIcon, SearchIcon } from "#web/shared/ui/icons.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { resultId } from "./result-id.ts";
import { SearchSkeleton } from "./search-skeleton.tsx";

export const LOADING = "Загружаем конспекты…";
export const NOT_FOUND = "Ничего не нашлось";

const SearchResults = lazy(async () => {
  const results = await import("./search-results.tsx");
  return { default: results.SearchResults };
});

const shortcut = (): string => (/Mac|iPhone|iPad/u.test(navigator.userAgent) ? "⌘K" : "Ctrl K");

/** The built page does not know the reader's system: the key appears once it is known instead of changing. */
const SearchShortcut = () => {
  const keys = useBrowserValue(shortcut, undefined);
  return keys === undefined ? null : (
    <kbd className="mr-3 hidden rounded-sm border border-rule px-1.5 py-px text-caption whitespace-nowrap transition-opacity duration-200 lg:inline starting:opacity-0">
      {keys}
    </kbd>
  );
};

type FieldProps = {
  readonly active: number;
  readonly fieldRef: React.RefObject<HTMLInputElement | null>;
  readonly hasPanel: boolean;
  readonly isTabbable: boolean;
  readonly onClear: () => void;
  readonly onFocus: () => void;
  readonly onKeyDown: (event: React.KeyboardEvent) => void;
  readonly onQuery: (query: string) => void;
  readonly query: string;
};

export const SearchField = ({
  active,
  fieldRef,
  hasPanel,
  isTabbable,
  onClear,
  onFocus,
  onKeyDown,
  onQuery,
  query,
}: FieldProps) => (
  <label className="hit-44 relative flex h-10 w-full items-center rounded-lg border border-rule bg-card text-faint transition-colors duration-150 focus-within:border-ink/40 focus-within:text-ink md:w-64 md:max-w-full lg:w-96">
    {/* The icon is padding, not a flex item: the input takes all the rest of the field, so a query is not clipped at the start. */}
    <span
      className={`pointer-events-none absolute left-2.5 flex ${query === "" ? "" : "max-[26rem]:hidden"}`}
    >
      <SearchIcon size={16} />
    </span>
    <input
      aria-activedescendant={hasPanel ? resultId(active) : undefined}
      aria-autocomplete="list"
      aria-controls={hasPanel ? "search-results" : undefined}
      aria-expanded={hasPanel}
      aria-label="Поиск по конспектам"
      className={`size-full min-w-0 flex-1 ${query === "" ? "pr-2 pl-8" : "pr-8 pl-2.5 min-[26rem]:pl-8"} bg-transparent text-body text-ink outline-none placeholder:text-faint lg:text-subhead [&::-webkit-search-cancel-button]:hidden`}
      enterKeyHint="search"
      onChange={(event) => {
        onQuery(event.target.value);
      }}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onPointerDown={onFocus}
      placeholder="Поиск"
      ref={fieldRef}
      role="combobox"
      tabIndex={isTabbable ? undefined : -1}
      type="search"
      value={query}
    />
    {query === "" ? (
      <SearchShortcut />
    ) : (
      <button
        aria-label="Очистить"
        className="absolute -top-0.5 right-0 flex h-11 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-150 hover:text-ink"
        onClick={onClear}
        type="button"
      >
        <CloseIcon size={16} />
      </button>
    )}
  </label>
);

type PanelProps = {
  readonly active: number;
  readonly hits: readonly SearchHit[];
  readonly limit: number;
  readonly onHover: (index: number) => void;
  readonly onMore: () => void;
  readonly onPick: () => void;
  readonly query: string;
  readonly stale: boolean;
  readonly status: string;
};

type PopoverProps = {
  readonly children: React.ReactNode;
  readonly isOpen: boolean;
};

/**
Right under the bar: full width on a phone, a dropdown under the field on a wide screen. It fades and
scales 0.98 → 1 in 150ms both ways (`[data-popover]` in `app.css`). To fade out it must stay in the DOM
after its content is gone, so it keeps the last content while closed; closed it is `display: none`,
`inert` and hidden from assistive technology.
*/
export const Popover = ({ children, isOpen }: PopoverProps) => {
  const [kept, setKept] = useState<React.ReactNode>(undefined);
  if (isOpen && kept !== children) {
    setKept(children);
  }
  return kept === undefined ? null : (
    <div
      aria-hidden={!isOpen}
      className="absolute inset-x-0 top-full z-50 border-b border-rule bg-card shadow-[0_12px_24px_-16px_rgba(0,0,0,0.35)] lg:mt-1 lg:rounded-xl lg:border"
      data-popover=""
      data-state={isOpen ? "open" : "closed"}
      inert={!isOpen}
    >
      {kept}
    </div>
  );
};

/** The list or its formulas did not draw. The query is in the address, so a reload brings the search back. */
const ResultsFailure = ({ error }: { readonly error: Error }) => (
  <div className="flex flex-col items-center gap-3 p-5 text-subhead text-muted">
    <p role="alert">Не удалось показать результаты ({failureDetail(error)})</p>
    <button
      className="min-h-11 cursor-pointer rounded-lg border border-rule bg-card px-3.5 font-semibold text-ink hover:bg-wash"
      onClick={() => {
        reloadSite(() => {
          globalThis.location.reload();
        });
      }}
      type="button"
    >
      Обновить
    </button>
  </div>
);

export const SearchPanel = ({
  active,
  hits,
  limit,
  onHover,
  onMore,
  onPick,
  query,
  status,
  stale,
}: PanelProps) => (
  <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-[inherit]" inert={stale}>
    {status === LOADING ? (
      <SearchSkeleton />
    ) : (
      <p className="px-5 text-center text-subhead text-muted not-empty:py-5" role="status">
        {status}
      </p>
    )}
    {status === NOT_FOUND && isChatConfigured() && (
      <div className="flex justify-center px-5 pb-5">
        <button
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-rule bg-card px-3.5 text-subhead font-semibold whitespace-nowrap text-ink hover:bg-wash [&_svg]:size-4.5 [&_svg]:shrink-0 [&_svg]:text-(--ai-accent)"
          onClick={() => {
            onPick();
            askInNewChat(query.trim());
          }}
          type="button"
        >
          <SparklesIcon />
          Спросить в чате
        </button>
      </div>
    )}
    {hits.length > 0 && (
      <FailureBoundary fallback={(error) => <ResultsFailure error={error} />}>
        <Suspense fallback={null}>
          <SearchResults
            active={active}
            hits={hits.slice(0, limit)}
            onHover={onHover}
            onPick={onPick}
          />
        </Suspense>
        {hits.length > limit && (
          <button
            className="mx-2 mb-2 block min-h-11 w-[calc(100%-1rem)] cursor-pointer rounded-lg text-subhead text-muted hover:bg-wash hover:text-ink"
            onClick={onMore}
            type="button"
          >
            Показать еще {hits.length - limit}
          </button>
        )}
      </FailureBoundary>
    )}
  </div>
);

type PhoneProps = {
  readonly children: React.ReactNode;
  readonly isOpen: boolean;
  readonly magnifierRef: React.RefObject<HTMLButtonElement | null>;
  readonly onCancel: () => void;
  readonly onOpen: () => void;
};

/** Keep the folded field focusable so tapping the magnifier raises the iOS keyboard immediately. */
export const PhoneFold = ({ children, isOpen, magnifierRef, onCancel, onOpen }: PhoneProps) => (
  <>
    <button
      aria-label="Поиск"
      className={`hit-44 relative size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rule bg-card text-muted hover:text-ink min-[21rem]:hidden ${isOpen ? "hidden" : "flex"}`}
      onClick={onOpen}
      ref={magnifierRef}
      type="button"
    >
      <SearchIcon size={18} />
    </button>
    <div data-phone-search={isOpen ? "open" : "closed"}>
      {children}
      {isOpen && (
        <button
          className="hit-44 relative h-10 shrink-0 cursor-pointer rounded-lg px-3 text-subhead text-muted hover:text-ink min-[21rem]:hidden"
          onClick={onCancel}
          type="button"
        >
          Отмена
        </button>
      )}
    </div>
  </>
);
