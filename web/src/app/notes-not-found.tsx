import type { JSX } from "react";

import { NotFound } from "@iamnalinor/better-judge/ui/not-found";
import { Link } from "react-router";

import { paths } from "#web/domain/paths.ts";

export const NotesNotFound = (): JSX.Element => (
  <NotFound
    action={
      <Link
        className="inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-subhead font-semibold text-paper no-underline motion-safe:transition-colors motion-safe:active:scale-97"
        data-notes-not-found-action=""
        to={paths.home()}
      >
        На главную
      </Link>
    }
    note="Возможно, ссылка устарела: лекцию переименовали или убрали."
    title="Такой страницы нет"
  />
);
