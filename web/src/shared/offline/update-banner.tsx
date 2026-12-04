import { RefreshIcon } from "#web/shared/ui/icons.tsx";

import { useApplyUpdate, useHasUpdate } from "./sw-registration.ts";

/** Slides in above the top bar when a new version of the site is ready. */
export const UpdateBanner = () => {
  const isReady = useHasUpdate();
  const { applyUpdate, isUpdating } = useApplyUpdate();
  return (
    <div
      aria-hidden={!isReady}
      className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isReady ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
    >
      <div className="overflow-hidden">
        <div className="border-b border-rule bg-wash text-footnote text-ink">
          <div className="mx-auto flex max-w-[1360px] items-center gap-4 px-4 py-2.5 sm:px-8">
            <span className="min-w-0 flex-1 leading-snug" role="status">
              {isUpdating
                ? "Загружаем новую версию…"
                : "Мы кое-что поменяли. Перезагрузи, чтобы увидеть изменения"}
            </span>
            <button
              className="inline-flex min-w-28 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75"
              disabled={isUpdating}
              onClick={applyUpdate}
              tabIndex={isReady ? 0 : -1}
              type="button"
            >
              {isUpdating && (
                <RefreshIcon className="shrink-0 motion-safe:animate-spin" size={14} />
              )}
              {isUpdating ? "Обновляем…" : "Обновить"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
