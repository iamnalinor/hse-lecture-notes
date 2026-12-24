import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { Link, type LinkProps } from "react-router";

import { dataUrl } from "#web/api/data-client.ts";
import { pudPageQuery } from "#web/api/queries.ts";

type Props = Omit<LinkProps, "to"> & { readonly to: string };

const loadAhead = async (client: QueryClient, id: string): Promise<void> => {
  try {
    const { teachers } = await client.query(pudPageQuery(id));
    for (const { photo } of teachers) {
      if (photo !== undefined) {
        new Image().src = dataUrl(photo);
      }
    }
  } catch {
    // The page loads the data itself and reports a failure then.
  }
};

/** A link to a syllabus: its data and the teachers' photos start loading when the pointer or the focus comes. */
export const PudLink = ({ to, ...props }: Props) => {
  const client = useQueryClient();
  const prefetch = () => {
    // The list of syllabi has nothing to load ahead.
    const id = /^\/programs\/([^/#]+)\//u.exec(to)?.[1];
    if (id !== undefined) {
      void loadAhead(client, id);
    }
  };
  return (
    <Link
      {...props}
      onFocus={prefetch}
      onPointerDown={prefetch}
      onPointerEnter={prefetch}
      to={to}
    />
  );
};
