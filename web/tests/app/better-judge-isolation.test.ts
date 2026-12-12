import { describe, expect, it } from "vitest";

const SOURCES = import.meta.glob<string>("../../src/**/*.{ts,tsx}", {
  eager: true,
  import: "default",
  query: "?raw",
});

const SECTION = "/features/contests/";
const PACKAGE = "@iamnalinor/better-judge";

const outside = Object.entries(SOURCES).filter(([file]) => !file.includes(SECTION));
const source = (suffix: string): string =>
  Object.entries(SOURCES).find(([file]) => file.endsWith(suffix))?.[1] ?? "";

describe("Better Judge stays out of the pages of notes", () => {
  it("is imported by nothing but the contests section", () => {
    expect(outside.filter(([, text]) => text.includes(PACKAGE)).map(([file]) => file)).toEqual([]);
  });

  it("is reached from the app through dynamic imports of the section, bar its route list", () => {
    const staticImports = [
      ...source("/app/router.tsx").matchAll(/^import .*features\/contests\/.*$/gmu),
    ];
    expect(staticImports.map(([line]) => line)).toEqual([
      'import { contestScreens } from "#web/features/contests/routes.ts";',
    ]);
    expect(source("/contests/routes.ts")).not.toContain(PACKAGE);
  });
});
