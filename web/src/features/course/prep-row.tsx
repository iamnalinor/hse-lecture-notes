import { Link } from "react-router";

import type { PrepEntry } from "#web/domain/schemas.ts";

import { paths } from "#web/domain/paths.ts";
import {
  isDated,
  isHighlighted,
  isListed,
  isUpcoming,
  prepKind,
  prepName,
  prepWhen,
} from "#web/domain/preps.ts";
import { BUTTON_SECONDARY, BUTTON_SIGNAL } from "#web/shared/ui/button.ts";

type Props = {
  readonly course: string;
  readonly preps: readonly PrepEntry[];
  readonly today: string;
};

const style = (prep: PrepEntry, today: string): string => {
  if (!isDated(prep)) {
    return BUTTON_SECONDARY;
  }
  if (!isUpcoming(prep, today)) {
    return `${BUTTON_SECONDARY} text-muted`;
  }
  return isHighlighted(prep, today) ? BUTTON_SIGNAL : BUTTON_SECONDARY;
};

/** A quiz whose day has passed: it is no longer worth a button, only its page and search remain. */
const isPastQuiz = (prep: PrepEntry, today: string): boolean =>
  prepKind(prep.id) === "quiz" && isDated(prep) && !isUpcoming(prep, today);

/** The time of an event ahead; a past one needs none. */
const when = (prep: PrepEntry, today: string): string | undefined =>
  isDated(prep) && !isUpcoming(prep, today) ? undefined : prepWhen(prep);

/**
A row of buttons, in the side column of a wide screen — a stack with the days on the right.

The preps that are still of use, in the order of the events, each styled by its state: ahead — with
its day, accented near the event; no day yet — neutral, with the module from the syllabus; past but not archived — quieter (an exam with
retakes). The home page shows only those ahead with a day. Archived preps (owner, 25.12.2026) and past
quizzes (owner, 30.11.2026) are hidden; their pages stay reachable by URL and search.
*/
export const PrepRow = ({ course, preps: allPreps, today }: Props) => {
  const preps = allPreps.filter((prep) => isListed(prep) && !isPastQuiz(prep, today));
  return preps.length === 0 ? null : (
    <div className="mt-2 flex w-full flex-wrap items-center gap-2 lg:mt-8">
      <h2
        className="mr-1 basis-full text-footnote font-semibold text-muted sm:basis-auto lg:basis-full lg:text-title3 lg:text-ink"
        id="course-preps"
      >
        Подготовка
      </h2>
      <nav
        aria-labelledby="course-preps"
        className="flex flex-wrap items-center gap-2 lg:w-full lg:flex-col lg:items-stretch"
      >
        {preps.map((prep) => (
          <Link
            className={`${style(prep, today)} lg:justify-between`}
            key={prep.id}
            to={paths.prep(course, prep.id)}
          >
            {prepName(prep.id, prep.quizNumber)}
            {when(prep, today) !== undefined && (
              <span className="font-normal">
                <span className="lg:hidden"> ·&nbsp;</span>
                {when(prep, today)}
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
};
