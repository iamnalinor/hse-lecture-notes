import {
  attributesToProps,
  type DOMNode,
  domToReact,
  Element,
  type HTMLReactParserOptions,
} from "html-react-parser";
import { createElement, type ReactElement, type ReactNode } from "react";

import { blockStyle } from "#web/domain/blocks.ts";
import { isRemarkTag, REMARK_TAGS, type RemarkTag } from "#web/domain/remarks.ts";

import { splitBlockName } from "./block-name.ts";
import { Block } from "./block.tsx";
import { Clause } from "./clause.tsx";
import { adjacentElement, childWithClass, hasClass, textOf } from "./dom-utils.ts";
import { ProblemFooter } from "./problem-footer.tsx";
import { Proof, Qed } from "./proof.tsx";
import { RefLink } from "./references/link.tsx";
import { columnLabel, headerLabels } from "./table-labels.ts";
import { TexMath } from "./tex-math.tsx";
import { renderTicketSection } from "./ticket-list.tsx";

export type TransformOptions = {
  /** Where `fig/<hash>.svg` of this document lives. */
  readonly assetBase: string;
  readonly sectionNumbers: ReadonlyMap<string, string>;
  /** React content appended to a section, by its id (the ticket generator of a colloquium page). */
  readonly slots: ReadonlyMap<string, ReactNode>;
  /**
  The theory page is a flat list of headings, notes have parts and numbered sections. On the program
  page wide tables turn into cards on a phone, a label-and-value table stacks its rows (`table-cards`,
  `table-pairs` in `prose.css`).
  */
  readonly variant: "legal" | "notes" | "prep" | "program" | "theory";
};

type Replace = NonNullable<HTMLReactParserOptions["replace"]>;
type Handler = (
  node: Element,
  options: TransformOptions,
  replace: Replace,
) => ReactElement | undefined;

/** A proof of a few lines is printed as in the PDF; a longer one gets a summary line with a toggle. */
const SHORT_PROOF_CHARS = 400;
const PART_HEADING = "mt-12 mb-4 border-t border-rule pt-7 text-title2 leading-tight font-bold";
/** Numbered topics inside a part of a lecture: one step below the part. */
const TOPIC_HEADING = "mt-11 mb-3 text-title3 leading-snug font-bold text-balance";
const TITLE_HEADING = "mt-11 mb-3 text-title2 leading-tight font-bold";

const children = (node: Element, replace: Replace): ReactNode =>
  domToReact(node.children as DOMNode[], { replace });

const math: Handler = (node) => <TexMath display={hasClass(node, "display")} tex={textOf(node)} />;

const reference: Handler = (node, _options, replace) => (
  <RefLink refId={node.attribs["data-ref"] ?? ""}>{children(node, replace)}</RefLink>
);

/** The solution that follows a problem (its answer is the solution's last line). */
const solutionOf = (node: Element, replace: Replace): ReactNode => {
  const next = adjacentElement(node, "next");
  return next !== undefined && hasClass(next, "nb-solution") ? children(next, replace) : undefined;
};

const blockHeading = (nameNode: Element, tag: RemarkTag | undefined, replace: Replace) => {
  const parsed = splitBlockName(nameNode.children as DOMNode[]);
  const isTagOnly = tag !== undefined && parsed.titleText === REMARK_TAGS[tag].label;
  return {
    label: parsed.label,
    title:
      isTagOnly || parsed.title.length === 0 ? null : domToReact([...parsed.title], { replace }),
  };
};

const clause: Handler = (node, _options, replace) => (
  <Clause
    id={node.attribs["id"]}
    number={node.attribs["data-number"]}
    term={node.attribs["data-term"]}
  >
    {children(node, replace)}
  </Clause>
);

const block: Handler = (node, options, replace) => {
  const kind = blockStyle(node.attribs["data-type"]);
  const nameNode = childWithClass(childWithClass(node, "nb-head") ?? node, "nb-name");
  const body = childWithClass(node, "nb-body");
  if (kind === undefined || nameNode === undefined || body === undefined) {
    return;
  }

  const rawTag = node.attribs["data-tag"];
  const tag = isRemarkTag(rawTag) ? rawTag : undefined;
  const name = blockHeading(nameNode, tag, replace);
  const solution = kind === "problem" ? solutionOf(node, replace) : undefined;

  return (
    <Block
      footer={kind === "problem" ? <ProblemFooter solution={solution} /> : undefined}
      id={node.attribs["id"]}
      isFlat={options.variant === "theory"}
      kind={kind}
      name={name}
      number={node.attribs["data-number"]}
      tag={tag}
    >
      {children(body, replace)}
    </Block>
  );
};

/** A solution is drawn inside the problem card, not after it. */
const absorbedSolution: Handler = (node) => {
  const previous = adjacentElement(node, "prev");
  const isAbsorbed = previous !== undefined && hasClass(previous, "nb-problem");
  return isAbsorbed ? <span hidden /> : undefined;
};

const firstElement = (nodes: readonly DOMNode[]): Element | undefined =>
  nodes.find((child): child is Element => child instanceof Element);

/** Remove the filter's opening proof label because the disclosure summary displays it. */
const proofLead = (proofNode: Element): Element | undefined => {
  const paragraph = firstElement(proofNode.children as DOMNode[]);
  if (paragraph?.name !== "p") {
    return undefined;
  }
  const [lead] = paragraph.children;
  return lead instanceof Element && lead.name === "em" && textOf(lead).startsWith("Доказательство")
    ? lead
    : undefined;
};

const isShortProof = (proofNode: Element): boolean => textOf(proofNode).length <= SHORT_PROOF_CHARS;

/** The proof's blocks with the QED mark at the end: in the last paragraph, or after a list or a formula. */
const withQed = (nodes: readonly DOMNode[], replace: Replace): ReactNode => {
  const last = nodes.findLast((child): child is Element => child instanceof Element);
  if (last?.name !== "p") {
    return [domToReact([...nodes], { replace }), <Qed inline={false} key="qed" />];
  }
  const index = nodes.indexOf(last);
  const paragraph = (
    <p key="last" {...attributesToProps(last.attribs)}>
      {domToReact(last.children as DOMNode[], { replace })}
      <Qed inline />
    </p>
  );
  return [domToReact(nodes.slice(0, index), { replace }), paragraph];
};

const proof: Handler = (node, _options, replace) => {
  const children = node.children as DOMNode[];
  if (isShortProof(node)) {
    return (
      <div className="mb-7" data-proof-body="">
        {withQed(children, replace)}
      </div>
    );
  }
  const lead = proofLead(node);
  const paragraph = lead?.parent;
  // A proof that opens with a list or display math has a paragraph of the lead alone: drop it whole.
  const isLeadOnly = paragraph instanceof Element && textOf(paragraph).trim() === textOf(lead);
  const body = children.filter((child) => !isLeadOnly || child !== paragraph);
  return (
    // Plain text: a reference in the title would turn a tap on the summary into a link or a preview.
    <Proof label={lead === undefined ? undefined : textOf(lead)}>{withQed(body, replace)}</Proof>
  );
};

const proofLabel: Handler = (node) => {
  const proofNode = node.parent?.parent;
  // A short proof keeps its run-in label, as in the PDF; a long one shows it in the summary.
  const isLead =
    proofNode instanceof Element && hasClass(proofNode, "nb-proof") && !isShortProof(proofNode);
  return isLead && proofLead(proofNode) === node ? <span hidden /> : undefined;
};

const image: Handler = (node, options) => {
  const { src, ...rest } = attributesToProps(node.attribs);
  return typeof src === "string" ? (
    <img
      {...rest}
      alt={node.attribs["alt"] ?? ""}
      loading="lazy"
      src={`${options.assetBase}${src}`}
    />
  ) : undefined;
};

/** A table of three or more columns does not fit a phone: it is read as a stack of cards. */
const CARD_COLUMNS = 3;

const tableClass = (isCards: boolean, isPairs: boolean): string => {
  if (isCards) {
    return "table-cards my-5 overflow-x-auto";
  }
  return isPairs ? "table-pairs my-5 overflow-x-auto" : "my-5 overflow-x-auto";
};

const table: Handler = (node, options, replace) => {
  const isProgram = options.variant === "program";
  const columns = isProgram ? headerLabels(node).length : 0;
  const isCards = columns >= CARD_COLUMNS;
  // Course overview tables use a label and value per row with no header.
  const isPairs = isProgram && columns === 0;
  const className = tableClass(isCards, isPairs);
  return (
    <div className={className}>
      <table {...attributesToProps(node.attribs)} role={isProgram ? "table" : undefined}>
        {children(node, replace)}
      </table>
    </div>
  );
};

/**
Cards restyle a program table with `display: block`, which drops its implicit table semantics in
some browsers: the roles are spelled out, so a screen reader still reads rows and column headers.
*/
const TABLE_ROLES: Readonly<Record<string, string>> = {
  tbody: "rowgroup",
  th: "columnheader",
  thead: "rowgroup",
  tr: "row",
};

const tablePart: Handler = (node, options, replace) =>
  options.variant === "program"
    ? createElement(
        node.name,
        { ...attributesToProps(node.attribs), role: TABLE_ROLES[node.name] },
        children(node, replace),
      )
    : undefined;

const SHORT_CELL_CHARS = 24;

/**
On the program page every cell carries its column name: a card shows it next to a short value
and above a long one.
*/
const cell: Handler = (node, options, replace) => {
  if (options.variant !== "program") {
    return;
  }
  return (
    <td
      {...attributesToProps(node.attribs)}
      data-inline={textOf(node).trim().length <= SHORT_CELL_CHARS ? "true" : undefined}
      data-label={columnLabel(node)}
      role="cell"
    >
      {children(node, replace)}
    </td>
  );
};

const section: Handler = (node, options, replace) => {
  const slot = options.slots.get(node.attribs["id"] ?? "");
  const compactTickets =
    options.variant === "prep" ? renderTicketSection(node, replace, slot) : undefined;
  if (compactTickets !== undefined) {
    return compactTickets;
  }
  const number = options.sectionNumbers.get(node.attribs["id"] ?? "");
  return (
    <section className="scroll-mt-6" data-section-number={number} id={node.attribs["id"]}>
      {children(node, replace)}
      {slot}
    </section>
  );
};

const legalHeading: Handler = (node, _options, replace) =>
  node.name === "h2" ? (
    <h2 className={PART_HEADING}>{children(node, replace)}</h2>
  ) : (
    <h3 className={TOPIC_HEADING}>{children(node, replace)}</h3>
  );

const heading: Handler = (node, options, replace) => {
  if (options.variant === "legal") {
    return legalHeading(node, options, replace);
  }
  const parentId = node.parent instanceof Element ? node.parent.attribs["id"] : undefined;
  const number = parentId === undefined ? undefined : options.sectionNumbers.get(parentId);
  if (node.name === "h1") {
    return (
      <h2 className={options.variant === "notes" ? PART_HEADING : `mt-12 ${TITLE_HEADING}`}>
        {children(node, replace)}
      </h2>
    );
  }
  if (node.name === "h2") {
    return (
      <h3 className={options.variant === "notes" ? TOPIC_HEADING : TITLE_HEADING}>
        {number !== undefined && (
          <span className="mr-2 font-semibold text-muted tabular-nums">{number}</span>
        )}
        {children(node, replace)}
      </h3>
    );
  }
  return (
    <h4 className={`mt-8 mb-2 font-bold ${options.variant === "notes" ? "" : "text-title3"}`}>
      {children(node, replace)}
    </h4>
  );
};

const byTag: Readonly<Record<string, Handler>> = {
  h1: heading,
  h2: heading,
  h3: heading,
  img: image,
  section,
  table,
  tbody: tablePart,
  td: cell,
  th: tablePart,
  thead: tablePart,
  tr: tablePart,
};

const byClass: readonly (readonly [string, Handler])[] = [
  ["clause", clause],
  ["math", math],
  ["nb", block],
  ["nb-proof", proof],
  ["nb-solution", absorbedSolution],
];

const handlerFor = (node: Element): Handler | undefined => {
  if (node.name === "a" && node.attribs["data-ref"] !== undefined) {
    return reference;
  }
  return node.name === "em"
    ? proofLabel
    : (byTag[node.name] ?? byClass.find(([name]) => hasClass(node, name))?.[1]);
};

export const createReplacer = (options: TransformOptions): Replace => {
  const replace: Replace = (node) => {
    return node instanceof Element ? handlerFor(node)?.(node, options, replace) : undefined;
  };
  return replace;
};
