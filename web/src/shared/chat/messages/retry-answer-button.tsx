import { RotateCwIcon } from "#web/shared/ui/icons.tsx";

import { RetryIcon } from "../icons.tsx";

export const RetryAnswerButton = ({
  isFailure = false,
  onRetry,
}: {
  readonly isFailure?: boolean;
  readonly onRetry: () => void;
}) => (
  <button className="ai-btn ai-btn-2" onClick={onRetry} type="button">
    {isFailure ? <RotateCwIcon /> : <RetryIcon />}
    Повторить
  </button>
);
