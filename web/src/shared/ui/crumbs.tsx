import { Link } from "react-router";

type Props = {
  readonly current: string;
  readonly parentName: string;
  readonly parentTo: string;
};

/** Parent → page crumbs above the title of a document page. */
export const Crumbs = ({ current, parentName, parentTo }: Props) => (
  <nav
    aria-label="Навигация"
    className="flex items-center gap-2 pt-8 text-footnote text-muted lg:pt-12"
  >
    <Link className="text-muted no-underline hover:text-ink" to={parentTo}>
      {parentName}
    </Link>
    <span aria-hidden="true">/</span>
    <span className="text-ink">{current}</span>
  </nav>
);
