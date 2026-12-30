import { type JSX, useRef } from "react";

import { CopyButton } from "../copy-button.tsx";
import { ChatCodeHighlight } from "./code-highlight.tsx";

type Props = {
  readonly code: string;
  readonly lang: string;
};

/** Clean fenced code block with optional language label and 1-click copy button. */
export const ChatCodeBlock = ({ code, lang }: Props): JSX.Element => {
  const codeRef = useRef<HTMLElement>(null);
  // Firefox copies a selected `\r\n` as two line breaks.
  const shownCode = code.replaceAll("\r\n", "\n");

  return (
    <div className="ai-code">
      <div className="ai-code-head">
        <span>{lang === "" ? "код" : lang}</span>
        <CopyButton
          ariaLabel="Скопировать код"
          className="ai-code-copy"
          copiedAnnouncement="Код скопирован"
          copiedLabel="Скопировано"
          getSource={() => codeRef.current}
          label="Копировать"
          resource="Код"
          shownText={shownCode}
          text={code}
        />
      </div>
      <pre>
        <code ref={codeRef}>
          <ChatCodeHighlight code={shownCode} codeRef={codeRef} lang={lang} />
        </code>
      </pre>
    </div>
  );
};
