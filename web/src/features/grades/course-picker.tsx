import { useNavigate } from "react-router";

import type { PudIndexEntry } from "#web/domain/pud.ts";

import { paths } from "#web/domain/paths.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";

type Props = { readonly courses: readonly PudIndexEntry[]; readonly pickedId: string };

const Options = ({ courses }: Pick<Props, "courses">) =>
  courses.map(({ id, title }) => (
    <option key={id} value={id}>
      {title}
    </option>
  ));

/** A native list: twenty courses scroll in it better than in our own menu, on a phone above all. */
export const CoursePicker = ({ courses, pickedId }: Props) => {
  const navigate = useNavigate();
  const seminars = courses.filter(({ group }) => group === "nis");
  return (
    <span className="relative flex min-w-0 grow basis-60">
      <select
        aria-label="Курс"
        className="h-9 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-rule bg-card pr-9 pl-3 text-subhead font-semibold text-ink transition-colors duration-200 hover:bg-wash pointer-coarse:h-11"
        onChange={(event) => {
          void navigate(paths.calculator(event.target.value), { replace: true });
        }}
        value={pickedId}
      >
        <Options courses={courses.filter(({ group }) => group !== "nis")} />
        {seminars.length > 0 && (
          <optgroup label="НИС">
            <Options courses={seminars} />
          </optgroup>
        )}
      </select>
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex rotate-90 items-center text-muted">
        <ChevronIcon size={16} />
      </span>
    </span>
  );
};
