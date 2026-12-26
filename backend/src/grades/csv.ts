/** A file cut off or damaged on the way: half of it must not replace the last good marks. */
export class CsvError extends Error {}

/** The quoted cell that opens at `start`: its text and the position after the closing quote. */
function readQuoted(text: string, start: number): { cell: string; end: number } {
  let from = start + 1;
  let cell = "";
  for (;;) {
    const quote = text.indexOf('"', from);
    if (quote === -1) {
      throw new CsvError("unclosed quote");
    }
    cell += text.slice(from, quote);
    if (text[quote + 1] !== '"') {
      return { cell, end: quote + 1 };
    }
    // A doubled quote is a quote inside the cell.
    cell += '"';
    from = quote + 2;
  }
}

/** The cell that starts at `at` and the position of the separator after it. */
function readCell(text: string, at: number): { cell: string; end: number } {
  const isQuoted = text[at] === '"';
  const { cell, end: from } = isQuoted ? readQuoted(text, at) : { cell: "", end: at };
  const separator = /[,\n]/gu;
  separator.lastIndex = from;
  const end = separator.exec(text)?.index ?? text.length;
  const rest = text.slice(from, end).trim();
  if (isQuoted ? rest !== "" : rest.includes('"')) {
    throw new CsvError("a quote out of place");
  }
  return { cell: isQuoted ? cell.trim() : rest, end };
}

/** Rows of a CSV file as Google Sheets exports it: all of one width, quoted cells may hold commas, quotes and line breaks. */
export function parseCsv(source: string): string[][] {
  const text = source.replaceAll("\r\n", "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < text.length || row.length > 0) {
    const { cell, end } = readCell(text, at);
    row.push(cell);
    at = end + 1;
    if (text[end] === ",") {
      continue;
    }

    if (row.length !== (rows[0] ?? row).length) {
      throw new CsvError("rows of different width");
    }
    rows.push(row);
    row = [];
  }
  return rows;
}
