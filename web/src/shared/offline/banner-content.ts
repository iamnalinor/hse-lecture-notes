export const RELOAD_MESSAGE =
  "Часть страницы не загрузилась. Возможно, сайт обновился или прервалась связь. Перезагрузи страницу";
export const RELOAD_ROW =
  "mx-auto flex max-w-[1360px] flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-2.5 text-center sm:px-8";
export const BANNER_BUTTON =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75 aria-[busy=false]:mx-2.75";
export const BANNER_EVENT = "hln:update-control";
export type DiagnosticSink = (details: HTMLDetailsElement | null) => void;
export type BannerControl = {
  readonly hasLoadError: boolean;
  readonly sink: DiagnosticSink;
};
