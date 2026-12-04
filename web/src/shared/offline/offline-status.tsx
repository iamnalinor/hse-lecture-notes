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

/** Offline availability and the action or progress of downloading the remaining files. */
export const OfflineStatus = () => {
  const { canDownload, count, download, startDownload } = useOfflineStatus();
  if (count === undefined) {
    return null;
  }
  const isEverything = count.saved === count.total;
  if (!isEverything && download.kind === "running") {
    return (
      <span className="flex min-h-11 items-center gap-2 tabular-nums" role="status">
        <span
          aria-hidden="true"
          className="size-3.5 shrink-0 rounded-full border border-current border-r-transparent motion-safe:animate-spin"
        />
        Сохраняем материалы · {percent(download.done, download.total)}%
      </span>
    );
  }
  return (
    <span className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
      {isEverything && <span>Материалы доступны офлайн</span>}
      {download.kind === "failed" && <span role="status">{download.message}</span>}
      {canDownload && !isEverything && (
        <DownloadButton missingBytes={count.missingBytes} onClick={startDownload} />
      )}
    </span>
  );
};
