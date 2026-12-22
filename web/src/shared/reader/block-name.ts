import { type DOMNode, Element, Text } from "html-react-parser";

export type BlockName = {
  readonly label: string;
  /** The parenthesised title as DOM nodes (it may contain math). */
  readonly title: readonly DOMNode[];
  /** The title as plain text (math dropped), for comparisons. */
  readonly titleText: string;
};

const squash = (text: string): string => text.replaceAll(/\s+/g, " ");

const CLOSING = /\)\s*$/;

/** The build glues punctuation to a formula in `.nobr`, so the title's closing parenthesis may be inside it. */
const unwrapLast = (nodes: readonly DOMNode[]): readonly DOMNode[] => {
  const last = nodes.at(-1);
  return last instanceof Element && last.attribs["class"] === "nobr"
    ? [...nodes.slice(0, -1), ...(last.children as DOMNode[])]
    : nodes;
};

/** Pandoc combines the block label and title in one span. Split them for separate styles. */
export const splitBlockName = (nodes: readonly DOMNode[]): BlockName => {
  const [first, ...rest] = nodes;
  if (!(first instanceof Text)) {
    return { label: "", title: nodes, titleText: "" };
  }

  const text = squash(first.data);
  const open = text.indexOf("(");
  if (open === -1) {
    return { label: text.trim(), title: [], titleText: "" };
  }

  const parts: readonly DOMNode[] = [new Text(text.slice(open + 1)), ...unwrapLast(rest)];
  const title = parts
    .map((part, index) => {
      const plain = part instanceof Text ? squash(part.data) : undefined;
      if (plain === undefined) {
        return part;
      }
      return new Text(index === parts.length - 1 ? plain.replace(CLOSING, "") : plain);
    })
    .filter((part) => !(part instanceof Text && part.data === ""));

  return {
    label: text.slice(0, open).trim(),
    title,
    titleText: title
      .map((part) => (part instanceof Text ? part.data : ""))
      .join("")
      .trim(),
  };
};
