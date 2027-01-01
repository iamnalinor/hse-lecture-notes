import { expect, test } from "bun:test";

import { PULLS_URL, respond } from "../src/index";

const at = (path: string) => respond(new URL(`https://hse-preview.nalinor.dev${path}`));

test("the root goes to the pull requests", () => {
  expect(at("/").headers.get("Location")).toBe(PULLS_URL);
});

test("robots.txt lets agents read previews, the header forbids indexing", async () => {
  const response = at("/robots.txt");
  expect(await response.text()).toBe("User-agent: *\nAllow: /\n");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
});

test("a PR without the trailing slash is redirected to it", () => {
  expect(at("/pr-45?x=1").headers.get("Location")).toBe(
    "https://hse-preview.nalinor.dev/pr-45/?x=1",
  );
});

test("a PR path without its own Worker explains why there is no preview", async () => {
  const response = at("/pr-86/calculus/");
  expect(response.status).toBe(404);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  expect(await response.text()).toContain("Превью pr-86 нет");
});

test("anything else is a 404", () => {
  for (const path of ["/pr-/", "/pr-abc/", "/x", "/pr-1234567/", "/pr-0/", "/pr-000086/"]) {
    expect(at(path).status).toBe(404);
  }
});
