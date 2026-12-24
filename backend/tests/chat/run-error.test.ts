import { expect, test } from "bun:test";

import { runErrorMessage } from "../../src/chat/run-error";

test("public failures distinguish internal errors, timeouts and interrupted streams", () => {
  expect(runErrorMessage("internal_error", false)).toContain("Внутренняя ошибка");
  expect(runErrorMessage("internal_error", false)).not.toContain("время");
  expect(runErrorMessage("run_timeout", true)).toContain("Истекло время");
  expect(runErrorMessage("upstream_eof", true)).toContain("Полученный текст сохранен");
  expect(runErrorMessage("untrusted private payload", false)).not.toContain("untrusted");
});

test("run errors name the failure without telling the user to retry next to the retry button", () => {
  const message = runErrorMessage("upstream_error", false, "HTTP 502");
  expect(message).toBe("Сервис модели вернул ошибку (HTTP 502). Код: upstream_error.");
  expect(runErrorMessage("upstream_rate_limited", false, "HTTP 429")).toBe(
    "Провайдер модели отклонил запрос: превышен лимит запросов (HTTP 429). Код: upstream_rate_limited.",
  );
  expect(runErrorMessage("upstream_eof", true)).toBe(
    "Соединение с моделью оборвалось. Полученный текст сохранен. Код: upstream_eof.",
  );
  for (const code of ["internal_error", "run_timeout", "unknown", null]) {
    expect(runErrorMessage(code, false)).not.toContain("Попробуй");
  }
});
