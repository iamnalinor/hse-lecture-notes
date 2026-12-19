// Pages serves every build output from the site origin with a type derived from its
// extension, without HTTP headers of ours. The CSP lives in a meta tag of each HTML file, so
// anything a browser could open as a document must either carry that meta tag (HTML) or be
// inert. SVG and XML are checked against an allowlist of what TikZ and the sitemap produce;
// anything outside it fails the build instead of being sanitized.

const servedTypes = new Set([
  "avif",
  "css",
  "gif",
  "gz",
  "htm",
  "html",
  "ico",
  "jpeg",
  "jpg",
  "js",
  "json",
  "jsonl",
  "md",
  "mjs",
  "otf",
  "pdf",
  "png",
  "svg",
  "ttf",
  "txt",
  "wasm",
  "webmanifest",
  "webp",
  "woff",
  "woff2",
  "xml",
]);
const extensionless = new Set(["bj/curl/LICENSE"]);

const svgElements = new Set([
  "circle",
  "clipPath",
  "defs",
  "ellipse",
  "g",
  "line",
  "linearGradient",
  "path",
  "polygon",
  "polyline",
  "radialGradient",
  "rect",
  "stop",
  "svg",
  "symbol",
  "use",
]);
const svgAttributes = new Set([
  "clip-path",
  "clip-rule",
  "clipPathUnits",
  "cx",
  "cy",
  "d",
  "fill",
  "fill-opacity",
  "fill-rule",
  "gradientTransform",
  "gradientUnits",
  "height",
  "id",
  "offset",
  "opacity",
  "points",
  "preserveAspectRatio",
  "r",
  "rx",
  "ry",
  "stop-color",
  "stop-opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "transform",
  "version",
  "viewBox",
  "width",
  "x",
  "x1",
  "x2",
  "xlink:href",
  "href",
  "xmlns",
  "xmlns:xlink",
  "y",
  "y1",
  "y2",
]);
/* eslint-disable sonarjs/no-clear-text-protocols -- XML namespace names are identifiers that nothing fetches */
const namespaces = new Set([
  "http://www.w3.org/2000/svg",
  "http://www.w3.org/1999/xlink",
  "http://www.sitemaps.org/schemas/sitemap/0.9",
]);
/* eslint-enable sonarjs/no-clear-text-protocols -- end of the namespace list */
const sitemapElements = new Set(["lastmod", "loc", "url", "urlset"]);

const declaration = /^<\?xml version=(["'])1\.0\1(?: encoding=(["'])UTF-8\2)?\s*\?>/iu;
const comment = /<!--[\s\S]*?-->/gu;
// Only the five predefined XML entities: character references could spell out a namespace
// or a `javascript:` URL that the checks below would not see.
const entity = /&(?!(?:amp|lt|gt|quot|apos);)/u;

class InertnessError extends Error {}

function fail(problem: string): never {
  throw new InertnessError(problem);
}

/** Splits `key="value" rest` without regular expressions; anything else is unparsed markup. */
function splitAttribute(rest: string): [string, string, string] {
  const equals = rest.indexOf("=");
  const key = rest.slice(0, Math.max(equals, 0)).trimEnd();
  const value = rest.slice(equals + 1).trimStart();
  const quote = value.at(0);
  const close = quote === '"' || quote === "'" ? value.indexOf(quote, 1) : -1;
  if (close === -1 || equals <= 0 || /[\s"'/]/u.test(key)) {
    fail(`markup ${rest.slice(0, 40)}`);
  }
  return [key, value.slice(1, close), value.slice(close + 1).trimStart()];
}

function checkAttribute(key: string, value: string, isSvg: boolean): void {
  if (!(isSvg ? svgAttributes.has(key) : key === "xmlns")) {
    fail(`attribute ${key}`);
  }
  if (key.startsWith("xmlns") && !namespaces.has(value)) {
    fail(`namespace ${value}`);
  }
  if ((key === "href" || key === "xlink:href") && !value.startsWith("#")) {
    fail("external reference");
  }
}

/** Checks the inside of `<...>`: an allowed element name, then allowed attributes. */
function checkTag(inner: string, isSvg: boolean): void {
  const content = inner.replace(/^\//u, "").replace(/\/$/u, "");
  const nameEnd = content.search(/\s|$/u);
  const name = content.slice(0, nameEnd);
  if (!(isSvg ? svgElements : sitemapElements).has(name)) {
    fail(`element <${name}>`);
  }
  let rest = content.slice(nameEnd).trimStart();
  while (rest !== "") {
    const [key, value, next] = splitAttribute(rest);
    checkAttribute(key, value, isSvg);
    rest = next;
  }
}

function checkMarkup(text: string, isSvg: boolean): void {
  const body = text.replace(declaration, "").replaceAll(comment, "");
  if (entity.test(body)) {
    fail("character reference");
  }
  const [head = "", ...segments] = body.split("<");
  if (head.includes(">")) {
    fail("unparsed markup");
  }
  for (const segment of segments) {
    // Each `<` opens exactly one tag that closes before the text after it. CDATA, DOCTYPE
    // and processing instructions fail here or on their element name.
    const [inner = "", after, ...extra] = segment.split(">");
    if (after === undefined || extra.length > 0) {
      fail("unparsed markup");
    }
    checkTag(inner, isSvg);
  }
}

const cspMeta = /<meta http-equiv="Content-Security-Policy" content="[^"]+"\s*\/?>/iu;

function checkHtml(text: string): void {
  const csp = cspMeta.exec(text);
  if (csp === null || csp.index > 4096) {
    fail("HTML without a CSP meta tag in its head");
  }
  if (/<script/iu.test(text.slice(0, csp.index))) {
    fail("script before the CSP meta tag");
  }
}

/** Which check a served file needs; throws for files of a type nobody classified. */
function documentKind(file: string): "html" | "svg" | "xml" | undefined {
  const extension = /\.([a-z0-9]+)$/u.exec(file)?.[1];
  if (extension === undefined ? !extensionless.has(file) : !servedTypes.has(extension)) {
    throw new Error(`Unclassified build output: ${file}`);
  }
  if (extension === "htm") {
    return "html";
  }
  return extension === "html" || extension === "svg" || extension === "xml" ? extension : undefined;
}

export function assertInertDocument(file: string, bytes: Uint8Array): void {
  const kind = documentKind(file);
  if (kind === undefined) {
    return;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (kind === "html") {
      checkHtml(text);
    } else {
      checkMarkup(text, kind === "svg");
    }
  } catch (error) {
    const problem = error instanceof InertnessError ? error.message : "not UTF-8";
    throw new Error(`Active content (${problem}) in ${file}`, { cause: error });
  }
}
