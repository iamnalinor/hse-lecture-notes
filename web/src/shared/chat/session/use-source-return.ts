import { useState } from "react";

type SourceVisit = {
  /** The page the answer was read on. */
  readonly origin: string;
  readonly page: string;
  readonly owner: string;
  readonly isReturned: boolean;
};

/** The visit lasts while the reader is on the source; opening the panel again there returns to the answer. */
const currentVisit = (
  visit: null | SourceVisit,
  owner: string,
  isOpen: boolean,
): null | SourceVisit => {
  if (visit?.page !== globalThis.location.pathname || visit.owner !== owner) {
    return null;
  }
  return isOpen && !visit.isReturned ? { ...visit, isReturned: true } : visit;
};

/**
On a phone a link to the notes in an answer closes the panel. While the reader is on that page, reopening the
chat returns to the place in the answer they left (`useFollowSource`), and a question there is still about the
page they came from.
*/
export const useSourceReturn = (pathname: string, owner: string, isOpen: boolean) => {
  const [visit, setVisit] = useState<null | SourceVisit>(null);
  const current = currentVisit(visit, owner, isOpen);
  if (visit !== current) {
    setVisit(current);
  }
  return {
    askedFrom: current?.origin ?? pathname,
    readingSource: current !== null && !current.isReturned,
    /** The reader chose another chat: its questions are about the page on screen. */
    endVisit: () => {
      setVisit(null);
    },
    retainForSource: () => {
      setVisit({
        origin: current?.origin ?? pathname,
        page: globalThis.location.pathname,
        owner,
        isReturned: false,
      });
    },
  };
};
