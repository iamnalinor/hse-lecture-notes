import type { LocalRunner } from "@iamnalinor/better-judge/runner";

import { isProviderError } from "@iamnalinor/better-judge/contract";

const diagnosticEvent = "hln:resource-diagnostic";

// Forward any runner asset diagnostic («filename» — reason) without dropping unknown browser/network errors.
const resource = /^«[\w.+-]{1,160}» — \S/u;
const isAssetFailure = (message: string): boolean => resource.test(message);

export const runnerWithDiagnostics = (runner: LocalRunner): LocalRunner => ({
  ...runner,
  run: async (job, signal) => {
    globalThis.dispatchEvent(new CustomEvent(diagnosticEvent));
    try {
      return await runner.run(job, signal);
    } catch (error) {
      if (
        isProviderError(error) &&
        error.userMessage !== undefined &&
        isAssetFailure(error.userMessage) &&
        signal?.aborted !== true
      ) {
        globalThis.dispatchEvent(
          new CustomEvent(diagnosticEvent, {
            detail: `Не удалось загрузить ресурс локального запуска. ${error.userMessage}`,
          }),
        );
      }
      throw error;
    }
  },
});
