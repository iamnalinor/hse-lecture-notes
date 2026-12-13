import { alertCopyFailure, selectCopyText, writeClipboard } from "../src/api/write-clipboard.ts";

const resourceEvent = "hln:resource-diagnostic";
const updateEvent = "hln:update-control";
const state: { message?: string | undefined; hasUpdate: boolean; notice?: HTMLElement } = {
  hasUpdate: false,
};

const paragraph = (text: string): HTMLParagraphElement => {
  const element = document.createElement("p");
  element.textContent = text;
  return element;
};

const copyButton = (diagnostic: string, original: HTMLParagraphElement): HTMLButtonElement => {
  const button = document.createElement("button");
  const label = "Скопировать диагностику";
  button.type = "button";
  button.textContent = label;
  button.className = "underline";
  let attempt = 0;
  const copy = async (): Promise<void> => {
    const current = ++attempt;
    button.textContent = label;
    const failure = await writeClipboard(diagnostic);
    if (current !== attempt || !button.isConnected) {
      return;
    }
    if (failure === null) {
      button.textContent = "Диагностика скопирована";
      return;
    }
    alertCopyFailure("Диагностика загрузки", failure);
    selectCopyText(original);
  };
  button.addEventListener("click", () => void copy());
  return button;
};

const render = (): void => {
  state.notice?.remove();
  const diagnostic = state.message;
  if (diagnostic === undefined || document.querySelector("body") === null) {
    return;
  }
  const panel = document.createElement("aside");
  panel.dataset["resourceDiagnostic"] = "";
  panel.setAttribute("role", "alert");
  panel.className = "border-b border-rule bg-wash px-4 py-2 text-subhead text-ink";
  const original = paragraph(diagnostic);
  panel.append(original);
  if (state.hasUpdate) {
    panel.append(paragraph("Нажми «Обновить» вверху страницы и попробуй ещё раз."));
  }
  panel.append(copyButton(diagnostic, original));
  document.body.prepend(panel);
  state.notice = panel;
};

const show = (message: string | undefined): void => {
  state.message = message;
  render();
};

const pathOf = (value: string): string | undefined => {
  try {
    const url = new URL(value, location.origin);
    const path = url.pathname;
    return url.origin === location.origin &&
      path.includes("/assets/") &&
      /^[\w./-]{1,250}$/u.test(path) &&
      /\.(?:[cm]?js|css)$/u.test(path)
      ? path
      : undefined;
  } catch {
    return undefined;
  }
};

globalThis.addEventListener(
  "error",
  (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute("integrity")) {
      return;
    }
    let url: string | undefined;
    if (target instanceof HTMLScriptElement) {
      url = target.src;
    } else if (target instanceof HTMLLinkElement) {
      url = target.href;
    }
    const file = url === undefined ? undefined : pathOf(url);
    if (file !== undefined) {
      show(
        `Не удалось загрузить «${file}». Браузер сообщил об ошибке ресурса без HTTP-статуса или причины.`,
      );
    }
  },
  { capture: true },
);

globalThis.addEventListener("vite:preloadError", (event) => {
  const { payload } = event as Event & { payload?: unknown };
  if (!(payload instanceof Error)) {
    return;
  }
  const match =
    /^(Failed to fetch dynamically imported module: |Unable to preload CSS for )(\S+)$/u.exec(
      payload.message,
    );
  if (match?.[2] !== undefined) {
    const file = pathOf(match[2]);
    if (file !== undefined) {
      const reason =
        match[1]?.startsWith("Unable") === true
          ? "браузер не смог предзагрузить CSS"
          : "браузер не смог загрузить динамический модуль";
      show(`Не удалось загрузить «${file}» — ${reason}.`);
    }
  } else if (
    ["Importing a module script failed.", "error loading dynamically imported module"].includes(
      payload.message,
    )
  ) {
    show("Не удалось загрузить динамический модуль. Браузер не сообщил имя файла или HTTP-статус.");
  }
});

globalThis.addEventListener("DOMContentLoaded", render, { once: true });
globalThis.addEventListener(resourceEvent, (event) => {
  if (event instanceof CustomEvent) {
    show(typeof event.detail === "string" ? event.detail : undefined);
  }
});
globalThis.addEventListener(updateEvent, (event) => {
  state.hasUpdate = event instanceof CustomEvent && event.detail === true;
  if (state.message !== undefined) {
    render();
  }
});
