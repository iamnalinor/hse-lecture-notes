import type { JSX } from "react";

import { type CopyFeedback, useCopyFeedback } from "./copy-feedback.tsx";
import { CheckIcon, CopyIcon } from "./icons.tsx";

type CopyButtonProps = {
  readonly ariaLabel: string;
  readonly className: string;
  readonly copiedAnnouncement: string;
  readonly copiedAriaLabel?: string;
  readonly copiedLabel?: string;
  readonly feedback?: CopyFeedback;
  readonly getSource?: (button: HTMLButtonElement) => HTMLElement | null;
  readonly label?: string;
  readonly resource?: string;
  readonly showTooltip?: boolean;
  readonly shownText?: string;
  readonly text?: string;
  readonly title?: string;
};

const SwapIcons = (): JSX.Element => (
  <span aria-hidden="true" className="ai-ico-swap">
    <CopyIcon />
    <CheckIcon />
  </span>
);

const CopyLiveRegion = ({
  announcement,
  isCopied,
}: {
  readonly announcement: string;
  readonly isCopied: boolean;
}): JSX.Element => (
  <span className="sr-only" role="status">
    {isCopied ? announcement : ""}
  </span>
);

const TooltipCopyButton = ({
  buttonLabel,
  className,
  copiedAnnouncement,
  isCopied,
  onTrigger,
  title,
}: {
  readonly buttonLabel: string;
  readonly className: string;
  readonly copiedAnnouncement: string;
  readonly isCopied: boolean;
  readonly onTrigger: (button: HTMLButtonElement) => void;
  readonly title: string | undefined;
}): JSX.Element => (
  <span className={isCopied ? "ai-copy is-done" : "ai-copy"}>
    <button
      aria-label={buttonLabel}
      className={className}
      onClick={(event) => {
        onTrigger(event.currentTarget);
      }}
      title={title}
      type="button"
    >
      <SwapIcons />
    </button>
    <span aria-hidden="true" className="ai-tip">
      Скопировано
    </span>
    <CopyLiveRegion announcement={copiedAnnouncement} isCopied={isCopied} />
  </span>
);

const InlineCopyButton = ({
  buttonLabel,
  className,
  copiedAnnouncement,
  isCopied,
  onTrigger,
  title,
  visibleLabel,
}: {
  readonly buttonLabel: string;
  readonly className: string;
  readonly copiedAnnouncement: string;
  readonly isCopied: boolean;
  readonly onTrigger: (button: HTMLButtonElement) => void;
  readonly title: string | undefined;
  readonly visibleLabel: string | undefined;
}): JSX.Element => (
  <>
    <button
      aria-label={buttonLabel}
      className={isCopied ? `${className} is-done` : className}
      onClick={(event) => {
        onTrigger(event.currentTarget);
      }}
      title={title}
      type="button"
    >
      <span className={isCopied ? "ai-copy is-done" : "ai-copy"}>
        <SwapIcons />
      </span>
      {visibleLabel !== undefined && <span>{visibleLabel}</span>}
    </button>
    <CopyLiveRegion announcement={copiedAnnouncement} isCopied={isCopied} />
  </>
);

/** Shared copy button with smooth icon swap and screen-reader status announcement. */
export const CopyButton = (props: CopyButtonProps): JSX.Element => {
  const internal = useCopyFeedback(props.text ?? "", props.resource ?? "");
  const { copyText, isCopied } = props.feedback ?? internal;
  const buttonLabel = isCopied ? (props.copiedAriaLabel ?? props.ariaLabel) : props.ariaLabel;
  const onTrigger = (button: HTMLButtonElement): void => {
    void copyText(props.getSource?.(button), props.shownText);
  };

  if (props.showTooltip === true) {
    return (
      <TooltipCopyButton
        buttonLabel={buttonLabel}
        className={props.className}
        copiedAnnouncement={props.copiedAnnouncement}
        isCopied={isCopied}
        onTrigger={onTrigger}
        title={props.title}
      />
    );
  }

  return (
    <InlineCopyButton
      buttonLabel={buttonLabel}
      className={props.className}
      copiedAnnouncement={props.copiedAnnouncement}
      isCopied={isCopied}
      onTrigger={onTrigger}
      title={props.title}
      visibleLabel={isCopied ? (props.copiedLabel ?? props.label) : props.label}
    />
  );
};
