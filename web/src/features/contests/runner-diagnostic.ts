import type { LocalRunner } from "@iamnalinor/better-judge/runner";

import { isProviderError } from "@iamnalinor/better-judge/contract";

import { RESOURCE_EVENT, type ResourceDetail } from "#web/shared/offline/banner-content.ts";

const report = (message?: string): void => {
  globalThis.dispatchEvent(
    new CustomEvent<ResourceDetail>(RESOURCE_EVENT, { detail: { message, source: "runner" } }),
  );
};

/** Leaving the workspace: a failed local run no longer concerns the page that opens next. */
export const clearRunnerDiagnostic = (): void => {
  report();
};

export const runnerWithDiagnostics = (runner: LocalRunner): LocalRunner => ({
  ...runner,
  run: async (job, signal) => {
    report();
    try {
      return await runner.run(job, signal);
    } catch (error) {
      if (
        isProviderError(error) &&
        error.code === "runner-asset" &&
        error.userMessage !== undefined &&
        signal?.aborted !== true
      ) {
        report(`Не удалось загрузить ресурс локального запуска. ${error.userMessage}`);
      }
      throw error;
    }
  },
});
