export const FRAGMENT_POLICY =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// A direct navigation treats a fragment as a document. In the reader this metadata would
// instead be hoisted by React and restrict the host page. Older offline copies have no prefix.
export const FRAGMENT_HEAD = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAGMENT_POLICY}">`;
