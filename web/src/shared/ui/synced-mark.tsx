import { syncedHint, type SyncedPart } from "#web/domain/synced.ts";
import { Hint } from "#web/shared/ui/hint.tsx";
import { CheckIcon } from "#web/shared/ui/icons.tsx";

type Props = {
  readonly synced: readonly SyncedPart[];
  readonly title: string;
};

/**
A lecture title; when the note was checked against the real lecture or seminars, a small green tick follows it.
The tick sits in one `nowrap` span with the last word, so a wrapped title never leaves it alone on a line.
*/
export const SyncedTitle = ({ synced, title }: Props) => {
  const hint = syncedHint(synced);
  if (hint === null) {
    return (
      <span aria-hidden="true" className="group-hover:text-def">
        {title}
      </span>
    );
  }
  const cut = title.trimEnd().lastIndexOf(" ");
  const head = cut === -1 ? "" : title.slice(0, cut + 1);
  const last = cut === -1 ? title : title.slice(cut + 1);
  return (
    <>
      <span aria-hidden="true" className="group-hover:text-def">
        {head}
      </span>
      <span className="whitespace-nowrap" data-testid="title-tail">
        <span aria-hidden="true" className="group-hover:text-def">
          {last}
        </span>
        <SyncedTick synced={synced} />
      </span>
    </>
  );
};

const SyncedTick = ({ synced }: { readonly synced: readonly SyncedPart[] }) => {
  const hint = syncedHint(synced) ?? "";
  return (
    <Hint
      className="ml-1.5 inline-flex items-center justify-center align-middle text-ex after:absolute after:-inset-2"
      label={hint}
      tip={hint}
    >
      <CheckIcon size={14} />
    </Hint>
  );
};
