import { createContext, type JSX, type ReactNode, use, useMemo } from "react";

import { splitGluedPunctuation, splitTex } from "#web/domain/text.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";

import type { TableBlock } from "./markdown-table.ts";

import { ChatCodeBlock } from "./code-block.tsx";
import {
  type BlockSegment,
  type InlineSpan,
  isMaterialLink,
  parseChatBlocks,
  safeStreamCut,
  scanInlinePieces,
} from "./markdown-parse.ts";
import { SourceLink } from "./source-link.tsx";

export const MessageMaterialPathContext = createContext("");

const pushAnimatedWords = (nodes: ReactNode[], value: string, prefix: string): void => {
  const chunks = value.match(/\S+|\s+/g) ?? [value];
  for (const [cIdx, chunk] of chunks.entries()) {
    nodes.push(
      <span className={chunk.trim() === "" ? undefined : "ai-tok"} key={`${prefix}-${cIdx}`}>
        {chunk}
      </span>,
    );
  }
};

const mathClass = (isAnimated: boolean, hasGlued: boolean): string | undefined => {
  const names = [isAnimated && "ai-tok", hasGlued && "whitespace-nowrap"].filter(Boolean);
  return names.length === 0 ? undefined : names.join(" ");
};

const pushTexNodes = (
  nodes: ReactNode[],
  segment: string,
  opts: { readonly isAnimated: boolean; readonly keyPrefix: string },
): void => {
  const parts = splitTex(segment);
  let glued = "";
  for (const [idx, part] of parts.entries()) {
    if (part.kind === "math") {
      const next = parts[idx + 1];
      // A comma or semicolon right after a formula wraps with it, never alone onto the next line.
      [glued] = next?.kind === "text" ? splitGluedPunctuation(next.value) : [""];
      nodes.push(
        <span
          className={mathClass(opts.isAnimated, glued !== "")}
          key={`${opts.keyPrefix}-m-${idx}`}
        >
          <TexMath display={false} tex={part.value} />
          {glued}
        </span>,
      );
      continue;
    }
    const text = part.value.slice(glued.length);
    glued = "";
    if (opts.isAnimated) {
      pushAnimatedWords(nodes, text, `${opts.keyPrefix}-w-${idx}`);
    } else {
      nodes.push(text);
    }
  }
};

type RefAnchorArgs = {
  readonly key: string;
  readonly label: string;
  readonly onJumpToBlock?: ((blockId: string) => void) | undefined;
  readonly target: string;
};

const renderLink = (
  { key, label, onJumpToBlock, target }: RefAnchorArgs,
  path: string,
  isExternal: boolean,
): JSX.Element => {
  const inner: ReactNode[] = [];
  pushTexNodes(inner, label, { isAnimated: false, keyPrefix: `${key}-l` });
  if (isExternal) {
    return (
      <a className="ref" href={target} key={key} rel="noreferrer" target="_blank">
        {inner}
      </a>
    );
  }
  return (
    <SourceLink
      className="ref"
      key={key}
      onFollow={
        onJumpToBlock === undefined
          ? undefined
          : () => {
              onJumpToBlock(target);
            }
      }
      to={isMaterialLink(target) ? target : `${path}#${target}`}
    >
      {inner}
    </SourceLink>
  );
};

const renderInlineSpan = (
  span: InlineSpan,
  key: string,
  {
    path,
    onJumpToBlock,
  }: { readonly path: string; readonly onJumpToBlock: RefAnchorArgs["onJumpToBlock"] },
): JSX.Element => {
  if ("label" in span) {
    return renderLink(
      { key, label: span.label, onJumpToBlock, target: span.target },
      path,
      span.kind === "external-link",
    );
  }
  if (span.kind === "bold" || span.kind === "italic") {
    const Tag = span.kind === "bold" ? "strong" : "em";
    return (
      <Tag key={key}>
        <InlineTeX onJumpToBlock={onJumpToBlock} text={span.text} />
      </Tag>
    );
  }
  return <code key={key}>{span.text}</code>;
};

type InlineProps = {
  readonly isAnimated?: boolean;
  readonly onJumpToBlock?: RefAnchorArgs["onJumpToBlock"];
  readonly text: string;
};

/** Renders inline text with `$...$` KaTeX math, `**bold**`, `` `code` ``, and `a.ref` block links. */
export const InlineTeX = ({
  isAnimated = false,
  onJumpToBlock,
  text,
}: InlineProps): JSX.Element => {
  const path = use(MessageMaterialPathContext);
  const nodes: ReactNode[] = [];
  for (const piece of scanInlinePieces(text)) {
    if (piece.kind === "plain") {
      pushTexNodes(nodes, piece.text, { isAnimated, keyPrefix: `p-${piece.pos}` });
    } else {
      nodes.push(renderInlineSpan(piece.span, `t-${piece.pos}`, { path, onJumpToBlock }));
    }
  }
  return <>{nodes}</>;
};

type TableProps = {
  readonly block: TableBlock;
  readonly isStreaming: boolean;
  readonly onJumpToBlock: (blockId: string) => void;
};

/** A GFM table; cells hold inline Markdown and math like any paragraph. */
const ChatTable = ({ block, isStreaming, onJumpToBlock }: TableProps): JSX.Element => {
  const cell = (text: string) => (
    <InlineTeX isAnimated={isStreaming} onJumpToBlock={onJumpToBlock} text={text} />
  );
  return (
    <div className="ai-table">
      <table>
        <thead>
          <tr>
            {block.header.map((text, column) => (
              // eslint-disable-next-line @eslint-react/no-array-index-key -- columns are positional
              <th data-align={block.align[column] ?? undefined} key={column} scope="col">
                {cell(text)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            // eslint-disable-next-line @eslint-react/no-array-index-key -- rows are positional and only grow
            <tr key={rowIndex}>
              {row.map((text, column) => (
                // eslint-disable-next-line @eslint-react/no-array-index-key -- columns are positional
                <td data-align={block.align[column] ?? undefined} key={column}>
                  {cell(text)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const renderBlock = (
  block: BlockSegment,
  index: number,
  opts: { readonly isStreaming: boolean; readonly onJumpToBlock: (blockId: string) => void },
): JSX.Element => {
  if (block.kind === "blockquote") {
    return (
      <blockquote key={index}>
        {block.children.map((child, childIndex) => renderBlock(child, childIndex, opts))}
      </blockquote>
    );
  }
  if (block.kind === "code") {
    return <ChatCodeBlock code={block.value} key={index} lang={block.lang} />;
  }
  if (block.kind === "display-math") {
    return (
      <div className={opts.isStreaming ? "ai-math ai-tok" : "ai-math"} key={index}>
        <TexMath display tex={block.value} />
      </div>
    );
  }
  if (block.kind === "table") {
    return <ChatTable block={block} key={index} {...opts} />;
  }
  if (block.kind === "list") {
    const Tag = block.ordered ? "ol" : "ul";
    return (
      <Tag key={index}>
        {block.items.map((item, itemIdx) => (
          // eslint-disable-next-line @eslint-react/no-array-index-key -- ordered list items
          <li key={itemIdx}>
            <InlineTeX
              isAnimated={opts.isStreaming}
              onJumpToBlock={opts.onJumpToBlock}
              text={item}
            />
          </li>
        ))}
      </Tag>
    );
  }
  const Tag = block.kind === "heading" ? block.tag : "p";
  return (
    <Tag key={index}>
      <InlineTeX
        isAnimated={opts.isStreaming}
        onJumpToBlock={opts.onJumpToBlock}
        text={block.value}
      />
    </Tag>
  );
};

type AnswerProps = {
  readonly isStreaming: boolean;
  readonly onJumpToBlock: (blockId: string) => void;
  readonly text: string;
};

/** Exact `.ai-answer` renderer from prototype.html + fenced/inline code blocks. */
export const ChatMarkdown = ({ isStreaming, onJumpToBlock, text }: AnswerProps): JSX.Element => {
  const safe = isStreaming ? safeStreamCut(text) : text;
  const blocks = useMemo(() => parseChatBlocks(safe), [safe]);

  return (
    <div className="ai-answer">
      {blocks.map((block, index) => renderBlock(block, index, { isStreaming, onJumpToBlock }))}
    </div>
  );
};
