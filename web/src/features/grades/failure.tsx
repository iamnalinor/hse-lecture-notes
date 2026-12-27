import { OutdatedSiteError } from "#web/api/grades.ts";
import { TriangleExclamationPointIcon } from "#web/shared/chat/icons.tsx";
import { reloadSite } from "#web/shared/offline/site-reload.ts";
import { useApplyUpdate, useHasUpdate } from "#web/shared/offline/sw-registration.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { RotateCwIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";

type Props = {
  readonly error: Error;
  /** The marks of the last visit are below: the message is a line above them, not the whole page. */
  readonly hasMarks: boolean;
  readonly onRetry: () => void;
};

/** An old tab gets the same answer however often it asks: only the new version of the site helps. */
const ReloadButton = () => {
  const hasUpdate = useHasUpdate();
  const { applyUpdate, isUpdating } = useApplyUpdate();
  return (
    <button
      aria-busy={isUpdating}
      className={`${BUTTON_SECONDARY} shrink-0`}
      disabled={isUpdating}
      onClick={() => {
        if (hasUpdate) {
          applyUpdate();
        } else {
          reloadSite(() => {
            globalThis.location.reload();
          });
        }
      }}
      type="button"
    >
      {isUpdating ? <Spinner size={16} /> : <RotateCwIcon size={16} />}
      Обновить
    </button>
  );
};

/** Looks like the failure of the chat: a sign, what did not work, why, and one way out. */
export const Failure = ({ error, hasMarks, onRetry }: Props) => {
  const button =
    error instanceof OutdatedSiteError ? (
      <ReloadButton />
    ) : (
      <button className={`${BUTTON_SECONDARY} shrink-0`} onClick={onRetry} type="button">
        <RotateCwIcon size={16} />
        Повторить
      </button>
    );
  return hasMarks ? (
    <div
      className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-rule bg-card px-4 py-3"
      role="alert"
    >
      <TriangleExclamationPointIcon className="size-5 shrink-0 text-red" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-subhead font-semibold text-ink">
          Не удалось обновить, показаны прежние оценки
        </p>
        <p className="mt-0.5 text-footnote text-pretty wrap-anywhere text-muted">{error.message}</p>
      </div>
      {button}
    </div>
  ) : (
    <div className="flex min-h-96 flex-col items-center justify-center text-center" role="alert">
      <TriangleExclamationPointIcon className="size-7 text-red" />
      <p className="mt-3 text-body font-semibold text-ink">Не удалось загрузить оценки</p>
      <p className="mt-1 mb-5 max-w-80 text-subhead text-balance wrap-anywhere text-muted">
        {error.message}
      </p>
      {button}
    </div>
  );
};
