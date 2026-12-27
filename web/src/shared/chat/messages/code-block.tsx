import { type JSX, useRef } from "react";

import { useCopyFeedback } from "../copy-feedback.tsx";
import { CheckIcon, CopyIcon } from "../icons.tsx";
import { ChatCodeHighlight } from "./code-highlight.tsx";

type Props = {
  readonly code: string;
  readonly lang: string;
};

/** Clean fenced code block with optional language label and 1-click copy button. */
export const ChatCodeBlock = ({ code, lang }: Props): JSX.Element => {
  const codeRef = useRef<HTMLElement>(null);
  const { copyText, isCopied } = useCopyFeedback(code, "Код");
  // Firefox copies a selected `\r\n` as two line breaks.
  const shownCode = code.replaceAll("\r\n", "\n");

  return (
    <div className="ai-code">
      <div className="ai-code-head">
        <span>{lang === "" ? "код" : lang}</span>
        <button
          aria-label="Скопировать код"
          className={isCopied ? "ai-code-copy is-done" : "ai-code-copy"}
          onClick={() => {
            void copyText(codeRef.current, shownCode);
          }}
          type="button"
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
          <span>{isCopied ? "Скопировано" : "Копировать"}</span>
        </button>
      </div>
      <pre>
        <code ref={codeRef}>
          <ChatCodeHighlight code={shownCode} codeRef={codeRef} lang={lang} />
        </code>
      </pre>
    </div>
  );
};
