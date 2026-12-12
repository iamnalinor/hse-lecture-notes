import { Link } from "react-router";

type Props = {
  readonly current: string;
  readonly date?: string;
  readonly parentName: string;
  readonly parentTo: string;
};

export const DocumentByline = ({ current, date, parentName, parentTo }: Props) => (
  <p className="min-w-0 flex-1 text-subhead text-pretty text-muted">
    <Link className="-my-3 inline-block py-3 text-muted no-underline hover:text-ink" to={parentTo}>
      {parentName}
    </Link>{" "}
    <span aria-hidden="true" className="px-1 text-faint">
      /&nbsp;
    </span>
    <span className="font-semibold text-ink">{current}</span>
    {date !== undefined && (
      <>
        <span aria-hidden="true"> ·&nbsp;</span>
        <span className="whitespace-nowrap">{date}</span>
      </>
    )}
  </p>
);
