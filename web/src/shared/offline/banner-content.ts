export const RELOAD_MESSAGE =
  "Часть страницы не загрузилась. Возможно, сайт обновился или прервалась связь";
/** The static lecture stays readable when its script failed and the resource panel offers the reload. */
export const READER_WITHOUT_SCRIPT =
  "Конспект доступен для чтения. Поиск и другие функции заработают после обновления страницы.";
export const BANNER_ROW =
  "mx-auto flex max-w-page items-center justify-center gap-4 px-4 py-2.5 sm:px-8";
/** The one action of every banner: an icon keeps the width steady while the spinner runs. */
export const BANNER_BUTTON =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75";
export const REFRESH_LABEL = "Обновить";
/** Lucide rotate-cw (ISC): shared with the inline script, which has no React. */
export const REFRESH_ICON = "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5";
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
