import { failureDetail } from "#web/domain/failure.ts";
import { formatSize } from "#web/domain/text.ts";
import { DownloadIcon } from "#web/shared/ui/icons.tsx";

import { useOfflineStatus } from "./use-offline-status.ts";

/** Share of the bytes downloaded, rounded down: 100 % only when everything is in. */
const percent = (done: number, total: number): number =>
  total === 0 ? 0 : Math.floor((done / total) * 100);

type DownloadButtonProps = {
  readonly missingBytes: number | undefined;
  readonly onClick: () => void;
};

const DownloadButton = ({ missingBytes, onClick }: DownloadButtonProps) => (
  <button
    className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-rule px-2.5 py-1 text-subhead font-semibold whitespace-nowrap text-ink hover:bg-wash"
    onClick={onClick}
    type="button"
  >
    <DownloadIcon size={14} />
    Сохранить офлайн
    {missingBytes !== undefined && missingBytes > 0 && (
      <span className="font-normal text-muted">·&nbsp;{formatSize(missingBytes)}</span>
    )}
  </button>
);

const IdleStatus = ({
  canDownload,
  download,
  isEverything,
  missingBytes,
  startDownload,
}: {
  readonly canDownload: boolean;
  readonly download:
    | { readonly kind: "failed"; readonly message: string }
    | { readonly kind: "idle" };
  readonly isEverything: boolean;
  readonly missingBytes: number | undefined;
  readonly startDownload: () => void;
}) => {
  const hasDownloadButton = canDownload && !isEverything;
  const hasError = download.kind === "failed";
  if (!isEverything && !hasError && !hasDownloadButton) {
    return null;
  }
  return (
    <span className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
      {isEverything && <span>Материалы доступны офлайн</span>}
      {hasError && <span role="status">{download.message}</span>}
      {hasDownloadButton && <DownloadButton missingBytes={missingBytes} onClick={startDownload} />}
    </span>
  );
};

/** Offline availability and the action or progress of downloading the remaining files. */
export const OfflineStatus = () => {
  const { canDownload, count, countError, download, startDownload } = useOfflineStatus();
  if (countError !== null) {
    // A storage that cannot be read is not silence: without it the reader cannot know what is saved.
    return (
      <span className="min-h-11 text-subhead text-muted" role="status">
        Не удалось проверить, что сохранено офлайн ({failureDetail(countError)})
      </span>
    );
  }
  if (count === undefined) {
    return null;
  }
  const isEverything = count.saved === count.total;
  if (download.kind === "running" || download.kind === "paused") {
    if (isEverything) {
      return (
        <span className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
          <span>Материалы доступны офлайн</span>
        </span>
      );
    }
    if (download.kind === "paused") {
      return (
        <span className="flex min-h-11 items-center text-subhead text-muted" role="status">
          Нет сети. Сохраним материалы, когда она появится.
        </span>
      );
    }
    return (
      <span
        className="flex min-h-11 items-center gap-2 tabular-nums"
        role={download.source === "user" ? "status" : undefined}
      >
        Сохраняем материалы · {percent(download.done, download.total)}%
      </span>
    );
  }
  return (
    <IdleStatus
      canDownload={canDownload}
      download={download}
      isEverything={isEverything}
      missingBytes={count.missingBytes}
      startDownload={startDownload}
    />
  );
};
