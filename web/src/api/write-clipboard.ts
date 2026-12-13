import { redactCredentialFields } from "../domain/credential-redaction.ts";

export const alertCopyFailure = (resource: string, reason: string): void => {
  globalThis.alert(`Не удалось скопировать\nКопирование · ${resource} · ${reason}`);
};

export const selectCopyText = (node: HTMLElement): void => {
  const selection = globalThis.getSelection();
  if (selection === null) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
};

const browserReason = (error: unknown): string => {
  const name = error instanceof Error ? error.name : "";
  const thrownText = typeof error === "string" ? error : "";
  const message = error instanceof Error ? error.message : thrownText;
  const details = [name, message].filter((part) => part.trim() !== "").join(" · ");
  return details === "" ? "Браузер не сообщил причину" : redactCredentialFields(details);
};

export const writeClipboard = async (text: string): Promise<null | string> => {
  try {
    const browser: { readonly clipboard?: Partial<Clipboard> } = globalThis.navigator;
    const { clipboard } = browser;
    if (typeof clipboard?.writeText !== "function") {
      return "API буфера обмена недоступен";
    }
    await clipboard.writeText(text);
    return null;
  } catch (error) {
    return browserReason(error);
  }
};
