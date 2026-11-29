import { fileURLToPath } from "node:url";

import type { CourseSymbol } from "../../src/domain/courses.ts";

import { SITE_NAME } from "../../src/domain/seo.ts";
import { SYMBOLS } from "./symbols.ts";

export type Card = {
  readonly brandNote?: string;
  readonly isDocument?: boolean;
  readonly note: string;
  readonly offer?: string;
  readonly symbol?: CourseSymbol | undefined;
  readonly title: string;
  readonly titleSize?: number;
};

type Image = { readonly card: Card; readonly output: URL };

export const renderCards = async (images: readonly Image[]): Promise<void> => {
  if (images.length === 0) {
    return;
  }
  const jobs = images.map(({ card: { symbol, ...card }, output }) => ({
    card: {
      ...card,
      siteName: SITE_NAME,
      ...(symbol !== undefined && { symbol: SYMBOLS[symbol] }),
    },
    output: fileURLToPath(output),
  }));
  const script = fileURLToPath(new URL("render.py", import.meta.url));
  const render = Bun.spawn(["uv", "run", "--script", script], {
    stderr: "inherit",
    stdin: new TextEncoder().encode(JSON.stringify(jobs)),
    stdout: "inherit",
  });
  const code = await render.exited;
  if (code !== 0) {
    throw new Error(`Cover renderer exited with status ${String(code)}`);
  }
};
