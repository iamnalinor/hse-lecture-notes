import { redactCredentialFields } from "#web/domain/credential-redaction.ts";

export const alertCopyFailure = (resource: string, reason: string): void => {
  globalThis.alert(`Не удалось скопировать\n${resource} · ${reason}`);
};

export const selectCopyText = (node: HTMLElement): void => {
  const selection = globalThis.getSelection();
  if (selection === null) {
    return;
  }
  // WebKit can include the line break after a block when selecting the wrapper.
  const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const first = text.nextNode();
  if (first === null) {
    return;
  }
  text.currentNode = node;
  const last = text.lastChild() ?? first;
  const range = document.createRange();
  range.setStart(first, 0);
  range.setEnd(last, last.textContent?.length ?? 0);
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
