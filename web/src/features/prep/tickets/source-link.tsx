import type { ReactNode } from "react";

import { Link } from "react-router";

import type { TicketRef } from "#web/domain/schemas.ts";

import { paths } from "#web/domain/paths.ts";

const LINK = "text-footnote font-semibold text-def no-underline hover:underline";

/** Where a referenced block lives: this page (by anchor) or its lecture. */
export const SourceLink = ({
  blockRef,
  course,
  lecture,
  name,
  prepId,
}: {
  readonly blockRef: TicketRef;
  readonly course: string;
  readonly lecture: number | undefined;
  readonly name: ReactNode;
  readonly prepId: string;
}) => {
  if (blockRef.doc === prepId) {
    return (
      <Link className={LINK} to={{ hash: `#${blockRef.id}` }}>
        {name} ↑
      </Link>
    );
  }
  return (
    <Link className={LINK} to={paths.lecture(course, blockRef.doc, blockRef.id)}>
      {name}
      {lecture === undefined ? "" : `, лекция ${String(lecture)}`} →
    </Link>
  );
};
