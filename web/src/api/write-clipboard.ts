import { redactCredentialFields } from "../domain/credential-redaction.ts";

export const alertCopyFailure = (resource: string, reason: string): void => {
  globalThis.alert(`Не удалось скопировать\n${resource} · ${reason}`);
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
  return details === "" ? "The browser reported no reason" : redactCredentialFields(details);
};

export const writeClipboard = async (text: string): Promise<null | string> => {
  try {
    const browser: { readonly clipboard?: Partial<Clipboard> } = globalThis.navigator;
    const { clipboard } = browser;
    if (typeof clipboard?.writeText !== "function") {
      return "Clipboard API unavailable";
    }
    await clipboard.writeText(text);
    return null;
  } catch (error) {
    return browserReason(error);
  }
};
