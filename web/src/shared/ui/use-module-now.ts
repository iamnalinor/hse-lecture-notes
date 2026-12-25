import { useQuery } from "@tanstack/react-query";

import { curriculumQuery } from "#web/api/queries.ts";
import { moduleNow, type ModuleNow } from "#web/domain/module-now.ts";

import { useToday } from "./today.ts";

/** The module of today for a page to open at; `undefined` while the study plan is not known. */
export const useModuleNow = (): ModuleNow | undefined => {
  const today = useToday();
  const { data } = useQuery(curriculumQuery);
  return data === undefined ? undefined : moduleNow(data.moduleSpans, today);
};
