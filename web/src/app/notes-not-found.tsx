import type { JSX } from "react";

import { NotFound } from "@iamnalinor/better-judge/ui/not-found";

import { HomeLink } from "./home-link.tsx";

export const NotesNotFound = (): JSX.Element => (
  <NotFound
    action={<HomeLink />}
    note="Возможно, ссылка устарела: лекцию переименовали или убрали."
    title="Такой страницы нет"
  />
);
