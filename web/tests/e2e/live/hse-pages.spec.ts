import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { z } from "zod";

import { parseGroupPage } from "../../../src/features/contests/hse-adapter/parse-group-page.ts";
import { parseStreamPage } from "../../../src/features/contests/hse-adapter/parse-stream-page.ts";

type DomConstructor = new (html: string) => { readonly window: Window };
const { JSDOM } = z
  .object({
    JSDOM: z.custom<DomConstructor>((value) => typeof value === "function"),
  })
  .parse(createRequire(import.meta.url)("jsdom"));

async function publicPage(path: string) {
  const url = new URL(path, "https://contest.solutions");
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  expect(response.ok, `Anonymous GET ${path}`).toBe(true);
  return { url, dom: new JSDOM(await response.text()) };
}

test("reads participant contests from the public HSE stream", async () => {
  const { dom, url } = await publicPage("/hse/");
  try {
    expect(parseStreamPage(dom.window.document, url).length).toBeGreaterThan(0);
  } finally {
    dom.window.close();
  }
});

for (const group of ["261", "262", "263", "2610"]) {
  test(`reads a homework upload deadline from public group ${group}`, async () => {
    const { dom, url } = await publicPage(`/hse/${group}/`);
    try {
      const page = parseGroupPage(dom.window.document, url);
      expect(page?.homeworks.some(({ deadlineAt }) => deadlineAt !== null)).toBe(true);
    } finally {
      dom.window.close();
    }
  });
}
