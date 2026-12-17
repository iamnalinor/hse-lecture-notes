import { useLayoutEffect, useRef, useState } from "react";

import { Spinner } from "#web/shared/ui/spinner.tsx";

import {
  BANNER_BUTTON,
  BANNER_EVENT,
  type BannerControl,
  RELOAD_MESSAGE,
  RELOAD_ROW,
} from "./banner-content.ts";
import { useApplyUpdate, useHasUpdate } from "./sw-registration.ts";

const reload = () => {
  globalThis.location.reload();
};

const useDiagnostic = (hasLoadError: boolean) => {
  const [details, setDetails] = useState<HTMLDetailsElement | null>(null);
  const slotRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // Take over the inline script's fallback, including errors raised before React mounted.
    globalThis.dispatchEvent(
      new CustomEvent<BannerControl>(BANNER_EVENT, { detail: { sink: setDetails, hasLoadError } }),
    );
    return () => {
      globalThis.dispatchEvent(new CustomEvent(BANNER_EVENT));
    };
  }, [hasLoadError]);
  useLayoutEffect(() => {
    if (details === null) {
      return;
    }
    slotRef.current?.append(details);
    return () => {
      details.remove();
    };
  }, [details]);
  return { hasDetails: details !== null, slotRef };
};

const BannerRow = ({
  isVisible,
  showReload,
}: {
  readonly isVisible: boolean;
  readonly showReload: boolean;
}) => {
  const { applyUpdate, isUpdating } = useApplyUpdate();
  return (
    <div
      className={
        showReload
          ? RELOAD_ROW
          : "mx-auto flex max-w-[1360px] items-center justify-center gap-4 px-4 py-2.5 sm:px-8"
      }
    >
      <span className="min-w-0 leading-snug" role="status">
        {showReload ? RELOAD_MESSAGE : "Мы кое-что поменяли. Перезагрузи, чтобы увидеть изменения"}
        {isUpdating && <span className="sr-only"> (загружается новая версия)</span>}
      </span>
      {/* Reserve half of the spinner and gap (14px + 8px) on each side while idle. */}
      <button
        aria-busy={isUpdating}
        className={BANNER_BUTTON}
        disabled={isUpdating}
        onClick={showReload ? reload : applyUpdate}
        tabIndex={isVisible ? 0 : -1}
        type="button"
      >
        {isUpdating && <Spinner />}
        {showReload ? "Перезагрузить" : "Обновить"}
      </button>
    </div>
  );
};

export const UpdateBanner = ({ hasLoadError = false }: { readonly hasLoadError?: boolean }) => {
  const isReady = useHasUpdate();

  const ref = useRef<HTMLDivElement>(null);
  const { hasDetails, slotRef } = useDiagnostic(hasLoadError);
  const shouldShowReload = !isReady && (hasLoadError || hasDetails);
  const isVisible = isReady || shouldShowReload;
  useLayoutEffect(() => {
    const banner = ref.current;
    if (!isVisible || banner === null) {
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
  }, [isVisible]);

  return (
    <div
      aria-hidden={!isVisible}
      className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isVisible ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      ref={ref}
    >
      <div className="overflow-hidden">
        <div className="border-b border-rule bg-wash text-subhead text-ink">
          <BannerRow isVisible={isVisible} showReload={shouldShowReload} />
          <div ref={slotRef} />
        </div>
      </div>
    </div>
  );
};
