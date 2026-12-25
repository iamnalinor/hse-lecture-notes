import { useLayoutEffect, useRef, useState } from "react";

import { RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

import {
  BANNER_BUTTON,
  BANNER_EVENT,
  BANNER_ROW,
  type BannerControl,
  REFRESH_LABEL,
  RELOAD_MESSAGE,
  type ResourceNotice,
} from "./banner-content.ts";
import { useIsOnline } from "./online-status.ts";
import { reloadSite } from "./site-reload.ts";
import { useApplyUpdate, useHasUpdate } from "./sw-registration.ts";

const reload = () => {
  reloadSite(() => {
    globalThis.location.reload();
  });
};

const useResourceNotice = (hasLoadError: boolean) => {
  const [notice, setNotice] = useState<null | ResourceNotice>(null);
  const details = notice?.details;
  const slotRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // Take over the inline script's fallback, including errors raised before React mounted.
    globalThis.dispatchEvent(
      new CustomEvent<BannerControl>(BANNER_EVENT, { detail: { sink: setNotice, hasLoadError } }),
    );
    return () => {
      globalThis.dispatchEvent(new CustomEvent(BANNER_EVENT));
    };
  }, [hasLoadError]);
  useLayoutEffect(() => {
    if (details === undefined) {
      return;
    }
    slotRef.current?.append(details);
    return () => {
      details.remove();
    };
  }, [details]);
  return { hasFailure: notice !== null, slotRef };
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
    className={BANNER_BUTTON}
    disabled={isUpdating}
    onClick={onClick}
    tabIndex={isVisible ? 0 : -1}
    type="button"
  >
    {isUpdating ? <Spinner /> : <RotateCwIcon size={14} />}
    {REFRESH_LABEL}
  </button>
);

type BannerMode = "load-error" | "reload" | "update";

const messageOf = (mode: BannerMode, isOnline: boolean, isReady: boolean): string => {
  if (mode === "load-error") {
    return loadErrorMessage(isOnline, isReady);
  }
  return mode === "reload"
    ? RELOAD_MESSAGE
    : "Мы кое-что поменяли. Перезагрузи, чтобы увидеть изменения";
};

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
  // With a waiting worker the new version is activated; otherwise the page loads again.
  const isUpdate = mode === "update" || (mode === "load-error" && isReady && isOnline);
  return (
    <div className={BANNER_ROW}>
      <span className="min-w-0 leading-snug" role="status">
        {messageOf(mode, isOnline, isReady)}
        {isUpdating && <span className="sr-only"> (загружается новая версия)</span>}
      </span>
      <RefreshButton
        isUpdating={isUpdating}
        isVisible={isVisible}
        onClick={isUpdate ? applyUpdate : reload}
      />
    </div>
  );
};

export const UpdateBanner = ({ hasLoadError = false }: { readonly hasLoadError?: boolean }) => {
  const isReady = useHasUpdate();

  const ref = useRef<HTMLDivElement>(null);
  const { hasFailure, slotRef } = useResourceNotice(hasLoadError);
  // A failed route explains itself on the page: the banner offers one refresh, without diagnostics.
  let mode: BannerMode | undefined;
  if (hasLoadError) {
    mode = "load-error";
  } else if (isReady) {
    mode = "update";
  } else if (hasFailure) {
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
      // `starting:`: a banner that mounts already open (the error page) slides out like any other.
      className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isVisible ? "grid-rows-[1fr] starting:grid-rows-[0fr]" : "grid-rows-[0fr]"}`}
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
