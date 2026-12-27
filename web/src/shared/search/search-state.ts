import { useEffect, useState } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router";

/** Hits drawn at once: each one may hold formulas, and KaTeX is the slow part of a keystroke. */
export const FIRST_HITS = 12;

export type SearchState = {
  readonly active: number;
  readonly isOpen: boolean;
  readonly isWanted: boolean;
  readonly limit: number;
  readonly query: string;
};

export const FOLDED: SearchState = {
  active: 0,
  isOpen: false,
  isWanted: false,
  limit: FIRST_HITS,
  query: "",
};

export const QUERY_PARAM = "q";

export const initialState = (search: string): SearchState => {
  const query = new URLSearchParams(search).get(QUERY_PARAM) ?? "";
  return query === "" ? FOLDED : { ...FOLDED, isOpen: true, isWanted: true, query };
};

/** Replace the query in place to keep the router's location key stable.
A navigation on every keystroke would reset the back bar and scroll to the URL anchor. */
export const putQuery = (query: string): void => {
  const url = new URL(globalThis.location.href);
  if (query.trim() === "") {
    url.searchParams.delete(QUERY_PARAM);
  } else {
    url.searchParams.set(QUERY_PARAM, query.trim());
  }
  if (url.href !== globalThis.location.href) {
    globalThis.history.replaceState(globalThis.history.state, "", url);
  }
};

/** Back and Forward bring back the page with its own query, not the one typed on the page just left. */
const useQueryOfEntry = (setState: React.Dispatch<React.SetStateAction<SearchState>>): void => {
  const { key, search } = useLocation();
  const navigation = useNavigationType();
  const [shownKey, setShownKey] = useState(key);
  if (key === shownKey) {
    return;
  }
  setShownKey(key);
  if (navigation === NavigationType.Pop) {
    setState((old) => {
      const next = initialState(search);
      return next.query === old.query ? old : { ...next, isWanted: old.isWanted || next.isWanted };
    });
  }
};

const useSearchAddress = (state: SearchState): void => {
  useEffect(() => {
    if (state.isOpen) {
      putQuery(state.query);
    }
  }, [state.isOpen, state.query]);
};

/** Keeps the typed query and the address of the page in step, both ways. */
export const useQueryInAddress = (
  state: SearchState,
  setState: React.Dispatch<React.SetStateAction<SearchState>>,
): void => {
  useQueryOfEntry(setState);
  useSearchAddress(state);
};
