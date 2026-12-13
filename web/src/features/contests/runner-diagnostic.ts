import type { LocalRunner } from "@iamnalinor/better-judge/runner";

import { isProviderError } from "@iamnalinor/better-judge/contract";

const diagnosticEvent = "hln:resource-diagnostic";

// Only the runner's display-safe intended asset diagnostics, with a constrained basename.
// Do not forward the underlying Error, its cause, or the user's source and output.
const resource = /^«[\w.+-]{1,160}» — (.+)$/u;
const details = [
  /^запрос файла завершился с HTTP [1-5]\d\d$/u,
  /^сбой (?:запроса файла|чтения ответа \(HTTP [1-5]\d\d\))(?: \((?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.|network error|Connection interrupted|unexpected redirect)\))?$/u,
  /^при чтении превышен допустимый размер файла(?: \(HTTP [1-5]\d\d\))?$/u,
  /^(?:контрольная сумма SHA-256 не совпала|не удалось распаковать gzip)$/u,
  /^некорректный (?:JSON при чтении|формат) списка файлов$/u,
  /^в списке отсутствуют обязательные файлы \([\w., -]+\)$/u,
];
const isAssetFailure = (message: string): boolean => {
  const detail = resource.exec(message)?.[1];
  return detail !== undefined && details.some((pattern) => pattern.test(detail));
};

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
