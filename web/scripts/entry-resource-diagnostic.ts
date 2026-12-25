import { alertCopyFailure, selectCopyText, writeClipboard } from "../src/api/write-clipboard.ts";
import {
  BANNER_BUTTON,
  BANNER_EVENT,
  BANNER_ROW,
  type BannerControl,
  REFRESH_ICON,
  REFRESH_LABEL,
  RELOAD_MESSAGE,
  RESOURCE_EVENT,
  type ResourceDetail,
  type ResourceNotice,
} from "../src/shared/offline/banner-content.ts";

const state: {
  message?: string | undefined;
  /** The local run reports and clears its own failures; page resources stay until a reload. */
  source?: "page" | "runner" | undefined;
  control?: BannerControl | undefined;
  wasRouteFailure?: boolean;
  notice?: HTMLElement;
} = {};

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

const diagnosticDetails = (diagnostic: string) => {
  const details = document.createElement("details");
  details.dataset["resourceDiagnostic"] = "";
  details.className =
    "mx-auto max-w-[720px] px-4 pb-2 text-center text-caption text-muted wrap-anywhere";
  const summary = document.createElement("summary");
  summary.className = "cursor-pointer";
  summary.textContent = "Диагностика";
  const original = paragraph(diagnostic);
  details.append(summary, original, copyButton(diagnostic, original));
  return details;
};

const refreshIcon = (): SVGSVGElement => {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  const attributes = {
    "aria-hidden": "true",
    fill: "none",
    height: "14",
    stroke: "currentColor",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-width": "2",
    viewBox: "0 0 24 24",
    width: "14",
  };
  for (const [name, value] of Object.entries(attributes)) {
    icon.setAttribute(name, value);
  }
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", REFRESH_ICON);
  icon.append(path);
  return icon;
};

const reloadButton = () => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = BANNER_BUTTON;
  button.append(refreshIcon(), REFRESH_LABEL);
  button.addEventListener("click", () => {
    globalThis.location.reload();
  });
  return button;
};

const fallbackPanel = ({ details }: ResourceNotice) => {
  const panel = document.createElement("aside");
  panel.setAttribute("role", "alert");
  panel.dataset["resourceNotice"] = "";
  panel.className = "border-b border-rule bg-wash text-subhead text-ink";
  const row = document.createElement("div");
  row.className = BANNER_ROW;
  row.append(paragraph(RELOAD_MESSAGE), reloadButton());
  panel.append(row, ...(details === undefined ? [] : [details]));
  return panel;
};

const currentNotice = (): null | ResourceNotice => {
  if (state.message === undefined) {
    return null;
  }
  return state.source === "runner" ? { details: diagnosticDetails(state.message) } : {};
};

const render = (): void => {
  state.notice?.remove();
  const notice = currentNotice();
  if (state.control !== undefined) {
    state.control.sink(notice);
    return;
  }
  // The entry script itself may have failed integrity checks. Keep recovery usable without React.
  if (notice === null || document.querySelector("body") === null) {
    return;
  }
  const panel = fallbackPanel(notice);
  document.body.prepend(panel);
  state.notice = panel;
};

const show = (message: string | undefined, source: "page" | "runner" = "page"): void => {
  state.message = message;
  state.source = message === undefined ? undefined : source;
  if (message !== undefined && source === "page") {
    console.error(message);
  }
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
      show(`Failed to load «${file}». The browser reported no HTTP status or reason.`);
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
    /^(Failed to fetch dynamically imported module: |error loading dynamically imported module: |Unable to preload CSS for )(\S+)$/u.exec(
      payload.message,
    );
  if (match?.[2] !== undefined) {
    const file = pathOf(match[2]);
    if (file !== undefined) {
      const reason =
        match[1]?.startsWith("Unable") === true ? "CSS preload failed" : "dynamic import failed";
      show(`Failed to load «${file}» — ${reason}.`);
    }
  } else if (payload.message === "Cannot load script due to integrity mismatch") {
    show("Dynamic module integrity check failed. The browser blocked the import.");
  } else if (
    ["Importing a module script failed.", "error loading dynamically imported module"].includes(
      payload.message,
    )
  ) {
    show("Dynamic import failed. The browser reported no file name or HTTP status.");
  }
});

globalThis.addEventListener("DOMContentLoaded", render, { once: true });
globalThis.addEventListener(RESOURCE_EVENT, (event) => {
  if (!(event instanceof CustomEvent)) {
    return;
  }
  // An event without a detail carries `null`: it clears whatever is shown.
  const detail = event.detail as null | ResourceDetail;
  if (detail !== null && typeof detail === "object") {
    // A new run or leaving the workspace clears only what the local run reported.
    if (detail.message !== undefined || state.source === "runner") {
      show(detail.message, "runner");
    }
    return;
  }
  show(detail ?? undefined);
});
globalThis.addEventListener(BANNER_EVENT, (event) => {
  const control = event instanceof CustomEvent ? (event.detail as BannerControl | null) : null;
  if (control !== null) {
    // A successful navigation replaces the failed route. Ignore transient unmounts in StrictMode.
    if (state.wasRouteFailure === true && !control.hasLoadError) {
      state.message = undefined;
    }
    state.wasRouteFailure = control.hasLoadError;
  }
  state.control = control ?? undefined;
  render();
});
