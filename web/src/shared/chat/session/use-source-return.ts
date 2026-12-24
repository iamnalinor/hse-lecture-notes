import { useState } from "react";

/**
On a phone a link to the notes in an answer closes the panel. While the reader is on that page, reopening the
chat returns to the place in the answer they left (`useFollowSource`).
*/
export const useSourceReturn = (owner: string, isOpen: boolean) => {
  const [visit, setVisit] = useState<null | { readonly page: string; readonly owner: string }>(
    null,
  );
  const isReading =
    visit !== null &&
    !isOpen &&
    visit.owner === owner &&
    visit.page === globalThis.location.pathname;
  if (visit !== null && !isReading) {
    setVisit(null);
  }
  return {
    readingSource: isReading,
    retainForSource: () => {
      setVisit({ page: globalThis.location.pathname, owner });
    },
  };
};
