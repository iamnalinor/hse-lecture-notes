import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { Link, type LinkProps } from "react-router";

import { dataUrl } from "#web/api/data-client.ts";
import { pudPageQuery } from "#web/api/queries.ts";

type Props = Omit<LinkProps, "to"> & { readonly to: string };

const loadAhead = async (client: QueryClient, id: string, hasPhotos: boolean): Promise<void> => {
  try {
    const { teachers } = await client.query(pudPageQuery(id));
    const shown = hasPhotos ? teachers : [];
    for (const { photo } of shown) {
      if (photo !== undefined) {
        new Image().src = dataUrl(photo);
      }
    }
  } catch {
    // The page loads the data itself and reports a failure then.
  }
};

/** A link to a syllabus or its calculator: its data and the teachers' photos start loading when the pointer or the focus comes. */
export const PudLink = ({ to, ...props }: Props) => {
  const client = useQueryClient();
  const prefetch = () => {
    // The lists of syllabi and of calculators have nothing to load ahead.
    const [, section, id] = /^\/(programs|grades\/calculator)\/([^/#]+)\//u.exec(to) ?? [];
    if (id !== undefined) {
      // The calculator shows no teachers.
      void loadAhead(client, id, section === "programs");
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
