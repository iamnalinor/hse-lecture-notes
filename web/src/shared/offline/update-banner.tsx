import { useLayoutEffect, useRef } from "react";

import { Spinner } from "#web/shared/ui/spinner.tsx";

import { useApplyUpdate, useHasUpdate } from "./sw-registration.ts";

/** Slides in above the top bar when a new version of the site is ready. */
export const UpdateBanner = () => {
  const isReady = useHasUpdate();
  const { applyUpdate, isUpdating } = useApplyUpdate();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    globalThis.dispatchEvent(new CustomEvent("hln:update-control", { detail: isReady }));
    return () => {
      globalThis.dispatchEvent(new CustomEvent("hln:update-control", { detail: false }));
    };
  }, [isReady]);
  useLayoutEffect(() => {
    const banner = ref.current;
    if (!isReady || banner === null) {
      return;
    }

    const style = banner.ownerDocument.documentElement.style;
    const updateHeight = () => {
      style.setProperty("--update-banner-height", `${banner.getBoundingClientRect().height}px`);
    };
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateHeight);
    observer?.observe(banner);
    updateHeight();
    return () => {
      observer?.disconnect();
      style.removeProperty("--update-banner-height");
    };
  }, [isReady]);

  return (
    <div
      aria-hidden={!isReady}
      className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isReady ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      ref={ref}
    >
      <div className="overflow-hidden">
        <div className="border-b border-rule bg-wash text-subhead text-ink">
          <div className="mx-auto flex max-w-[1360px] items-center justify-center gap-4 px-4 py-2.5 sm:px-8">
            <span className="min-w-0 leading-snug" role="status">
              Мы кое-что поменяли. Перезагрузи, чтобы увидеть изменения
              {isUpdating && <span className="sr-only"> (загружается новая версия)</span>}
            </span>
            {/* Reserve half of the spinner and gap (14px + 8px) on each side while idle. */}
            <button
              aria-busy={isUpdating}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-75 aria-[busy=false]:mx-2.75"
              disabled={isUpdating}
              onClick={applyUpdate}
              tabIndex={isReady ? 0 : -1}
              type="button"
            >
              {isUpdating && <Spinner />}
              Обновить
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
