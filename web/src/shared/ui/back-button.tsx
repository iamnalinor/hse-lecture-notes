import { Link, useNavigate } from "react-router";
import { z } from "zod";

import { ArrowLeftIcon } from "./icons.tsx";

/** React Router numbers the entries it has made in this tab; the one the reader arrived on is 0. */
const EntrySchema = z.object({ idx: z.number().positive() });

const hasPreviousPage = (): boolean => EntrySchema.safeParse(globalThis.history.state).success;

/**
The browser's own «back» while there is a page of the site to return to; for a reader who came by a
direct link, the parent in the site's structure. A real link: it opens in a new tab and works before
the scripts load.
*/
export const BackButton = ({ parentTo }: { readonly parentTo: string }) => {
  const navigate = useNavigate();
  return (
    <Link
      aria-label="Назад"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-rule bg-card text-ink no-underline hover:bg-wash"
      onClick={(event) => {
        const isPlainClick = !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
        if (!isPlainClick || !hasPreviousPage()) {
          return;
        }
        event.preventDefault();
        void navigate(-1);
      }}
      title="Назад"
      to={parentTo}
    >
      <ArrowLeftIcon size={16} />
    </Link>
  );
};
