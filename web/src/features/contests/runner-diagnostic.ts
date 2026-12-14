import type { LocalRunner } from "@iamnalinor/better-judge/runner";

import { isProviderError } from "@iamnalinor/better-judge/contract";

const diagnosticEvent = "hln:resource-diagnostic";

export const runnerWithDiagnostics = (runner: LocalRunner): LocalRunner => ({
  ...runner,
  run: async (job, signal) => {
    globalThis.dispatchEvent(new CustomEvent(diagnosticEvent));
    try {
      return await runner.run(job, signal);
    } catch (error) {
      if (
        isProviderError(error) &&
        error.code === "runner-asset" &&
        error.userMessage !== undefined &&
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
