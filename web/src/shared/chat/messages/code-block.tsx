import { type JSX, lazy, Suspense } from "react";

import { CopyFailure, useCopyFeedback } from "../copy-feedback.tsx";
import { CheckIcon, CopyIcon } from "../icons.tsx";

const Highlight = lazy(async () => {
  const { ChatCodeHighlight } = await import("./code-highlight.tsx");
  return { default: ChatCodeHighlight };
});

type Props = {
  readonly code: string;
  readonly lang: string;
};

/** Clean fenced code block with optional language label and 1-click copy button. */
export const ChatCodeBlock = ({ code, lang }: Props): JSX.Element => {
  const { copyText, failure, isCopied } = useCopyFeedback(code);

  return (
    <div className="ai-code">
      <div className="ai-code-head">
        <span>{lang === "" ? "код" : lang}</span>
        <button
          aria-label="Скопировать код"
          className={isCopied ? "ai-code-copy is-done" : "ai-code-copy"}
          onClick={() => {
            void copyText();
          }}
          type="button"
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
          <span>{isCopied ? "Скопировано" : "Копировать"}</span>
        </button>
      </div>
      <pre>
        <code>
          <Suspense fallback={code}>
            <Highlight code={code} lang={lang} />
          </Suspense>
        </code>
      </pre>
      <CopyFailure reason={failure} resource="Код" text={code} />
    </div>
  );
};
