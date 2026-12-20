export const RELOAD_MESSAGE =
  "Часть страницы не загрузилась. Возможно, сайт обновился или прервалась связь. Перезагрузи страницу";
/** The static lecture stays readable when its script failed and the resource panel offers the reload. */
export const READER_WITHOUT_SCRIPT =
  "Конспект доступен для чтения. Поиск и другие функции заработают после обновления страницы.";
export const RELOAD_ROW =
  "mx-auto flex max-w-[1360px] flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-2.5 text-center sm:px-8";
export const BANNER_BUTTON =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75 aria-[busy=false]:mx-2.75";
/** One action for a page that did not open: an icon keeps the width steady while the spinner runs. */
export const REFRESH_BUTTON =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75";
export const BANNER_EVENT = "hln:update-control";
/** `detail`: a message, or `{ source: "runner" }` with an optional message for the local run. */
export const RESOURCE_EVENT = "hln:resource-diagnostic";
export type ResourceDetail =
  | string
  | undefined
  | { readonly source: "runner"; readonly message?: string | undefined };
export type DiagnosticSink = (details: HTMLDetailsElement | null) => void;
export type BannerControl = {
  readonly hasLoadError: boolean;
  readonly sink: DiagnosticSink;
};
