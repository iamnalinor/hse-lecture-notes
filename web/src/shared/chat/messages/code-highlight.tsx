import { type JSX, type ReactNode, useEffect, useState } from "react";

const HIGHLIGHT_DEBOUNCE_MS = 150;

type Props = {
  readonly codeRef: { readonly current: HTMLElement | null };
  readonly code: string;
  readonly lang: string;
};

export const ChatCodeHighlight = ({ code, lang, codeRef }: Props): JSX.Element => {
  const [result, setResult] = useState<{ code: string; lang: string; nodes: ReactNode[] }>();
  useEffect(() => {
    const controller = new AbortController();
    const highlight = async (): Promise<void> => {
      // Keep the original text node mounted while the tokenizer loads.
      let nodes: ReactNode[] | undefined;
      try {
        const { highlightCode } = await import("./code-tokens.tsx");
        nodes = await highlightCode(code, lang);
      } catch {
        // Plain text remains usable if the optional grammar cannot load.
        return;
      }
      if (nodes === undefined || controller.signal.aborted) {
        return;
      }
      const tokens = nodes;
      const apply = () => {
        const selection = globalThis.getSelection();
        const element = codeRef.current;
        if (element === null) {
          return;
        }
        // Replacing selected text with token spans clears manual copy selection in WebKit.
        if (selection !== null && !selection.isCollapsed && selection.containsNode(element, true)) {
          document.addEventListener("selectionchange", apply, {
            once: true,
            signal: controller.signal,
          });
          return;
        }
        setResult({ code, lang, nodes: tokens });
      };
      apply();
    };
    // Streaming grows `code` on every delta: tokenize once it settles, not per delta.
    const timer = globalThis.setTimeout(() => {
      void highlight();
    }, HIGHLIGHT_DEBOUNCE_MS);
    return () => {
      controller.abort();
      globalThis.clearTimeout(timer);
    };
  }, [code, lang, codeRef]);
  return <>{result?.code === code && result.lang === lang ? result.nodes : code}</>;
};
