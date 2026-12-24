import { Link } from "react-router";

import { BackButton } from "./back-button.tsx";

type Props = {
  /** What is open now; omit it when the title right below says the same. */
  readonly current?: string | undefined;
  readonly parentName: string;
  /** Shown instead on a phone, where a long name would take several lines. */
  readonly parentShort?: string | undefined;
  readonly parentTo: string;
};

/** The row above a document's title: the way back, the list the document belongs to, what is open. */
export const DocumentByline = ({ current, parentName, parentShort, parentTo }: Props) => (
  <div className="flex min-w-0 flex-1 items-center gap-3">
    <BackButton parentTo={parentTo} />
    <p className="min-w-0 text-subhead text-pretty text-muted">
      <Link
        className="-my-3 inline-block py-3 text-muted no-underline hover:text-ink"
        to={parentTo}
      >
        <span className={parentShort === undefined ? undefined : "max-sm:hidden"}>
          {parentName}
        </span>
        {parentShort !== undefined && <span className="sm:hidden">{parentShort}</span>}
      </Link>
      {current !== undefined && (
        <>
          {" "}
          <span aria-hidden="true" className="px-1 text-faint">
            /&nbsp;
          </span>
          <span className="font-semibold text-ink">{current}</span>
        </>
      )}
    </p>
  </div>
);
