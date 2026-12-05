import { type Element, htmlToDOM } from "html-react-parser";

const tags = new Set(
  "section h1 h2 h3 h4 h5 h6 p a span ul li div ol em strong figure img figcaption table colgroup col thead tbody tr th td details summary code pre sup sub hr br blockquote dl dt dd i b s math semantics mrow mi mo munderover mn msubsup annotation mspace".split(
    " ",
  ),
);
const attributes = new Set(
  "class id role tabindex aria-hidden alt start type colspan rowspan scope span style href src xmlns display encoding width data-ref data-number data-table-label data-term data-type data-tag data-source-number".split(
    " ",
  ),
);

const isSafeAttribute = (name: string, value: string): boolean => {
  if (name === "href" || name === "src") {
    const url = URL.parse(value, "https://example.org/");
    return url !== null && ["https:", "http:", "mailto:"].includes(url.protocol);
  }
  return name === "style"
    ? /^(?:text-align:\s*(?:center|left|right)|width:\s*\d{1,3}%);?$/u.test(value)
    : attributes.has(name);
};

/** Fail the static build before a fragment outside the notes markup vocabulary can be published. */
export const checkFragment = (html: string, path: string): void => {
  const pending: Element["children"] = [...htmlToDOM(html)];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node === undefined || !("attribs" in node)) {
      continue;
    }
    if (
      !tags.has(node.name) ||
      Object.entries(node.attribs).some(([name, value]) => !isSafeAttribute(name, value))
    ) {
      throw new Error(`Unsupported element or attribute in ${path}: <${node.name}>`);
    }
    pending.push(...node.children);
  }
};
