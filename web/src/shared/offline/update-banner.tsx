import { useLayoutEffect, useRef, useState } from "react";

import { RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

import {
  BANNER_BUTTON,
  BANNER_EVENT,
  type BannerControl,
  REFRESH_BUTTON,
  RELOAD_MESSAGE,
  RELOAD_ROW,
} from "./banner-content.ts";
import { useIsOnline } from "./online-status.ts";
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

/** The route could not load its code or styles: say why in one sentence and offer one way out. */
const loadErrorMessage = (isOnline: boolean, isReady: boolean): string => {
  if (!isOnline) {
    return "Нет интернета. Открытые раньше конспекты доступны и без него";
  }
  return isReady
    ? "Сайт обновился, а эта вкладка открыта на старой версии"
    : "Страница не загрузилась. Возможно, сайт обновился или прервалась связь";
};

const RefreshButton = ({
  isVisible,
  onClick,
  isUpdating,
}: {
  readonly isVisible: boolean;
  readonly onClick: () => void;
  readonly isUpdating: boolean;
}) => (
  <button
    aria-busy={isUpdating}
    className={REFRESH_BUTTON}
    disabled={isUpdating}
    onClick={onClick}
    tabIndex={isVisible ? 0 : -1}
    type="button"
  >
    {isUpdating ? <Spinner /> : <RotateCwIcon size={14} />}
    Обновить
  </button>
);

type BannerMode = "load-error" | "reload" | "update";

const BannerRow = ({
  isVisible,
  mode,
}: {
  readonly isVisible: boolean;
  readonly mode: BannerMode;
}) => {
  const isReady = useHasUpdate();
  const isOnline = useIsOnline();
  const { applyUpdate, isUpdating } = useApplyUpdate();
  if (mode === "load-error") {
    return (
      <div className={RELOAD_ROW}>
        <span className="min-w-0 leading-snug" role="status">
          {loadErrorMessage(isOnline, isReady)}
          {isUpdating && <span className="sr-only"> (загружается новая версия)</span>}
        </span>
        {/* With a waiting worker the new version is activated; otherwise the page loads again. */}
        <RefreshButton
          isUpdating={isUpdating}
          isVisible={isVisible}
          onClick={isReady && isOnline ? applyUpdate : reload}
        />
      </div>
    );
  }
  const isReloadMode = mode === "reload";
  return (
    <div
      className={
        isReloadMode
          ? RELOAD_ROW
          : "mx-auto flex max-w-[1360px] items-center justify-center gap-4 px-4 py-2.5 sm:px-8"
      }
    >
      <span className="min-w-0 leading-snug" role="status">
        {isReloadMode
          ? RELOAD_MESSAGE
          : "Мы кое-что поменяли. Перезагрузи, чтобы увидеть изменения"}
        {isUpdating && <span className="sr-only"> (загружается новая версия)</span>}
      </span>
      {isReloadMode ? (
        // Reserve half of the spinner and gap (14px + 8px) on each side while idle.
        <button
          className={BANNER_BUTTON}
          onClick={reload}
          tabIndex={isVisible ? 0 : -1}
          type="button"
        >
          Перезагрузить
        </button>
      ) : (
        <RefreshButton isUpdating={isUpdating} isVisible={isVisible} onClick={applyUpdate} />
      )}
    </div>
  );
};

export const UpdateBanner = ({ hasLoadError = false }: { readonly hasLoadError?: boolean }) => {
  const isReady = useHasUpdate();

  const ref = useRef<HTMLDivElement>(null);
  const { hasDetails, slotRef } = useDiagnostic(hasLoadError);
  // A failed route explains itself on the page: the banner offers one refresh, without diagnostics.
  let mode: BannerMode | undefined;
  if (hasLoadError) {
    mode = "load-error";
  } else if (isReady) {
    mode = "update";
  } else if (hasDetails) {
    mode = "reload";
  }
  const isVisible = mode !== undefined;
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
          <BannerRow isVisible={isVisible} mode={mode ?? "update"} />
          <div hidden={hasLoadError} ref={slotRef} />
        </div>
      </div>
    </div>
  );
};
