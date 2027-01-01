import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { createElement, type PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pageSeoQuery } from "#web/api/queries.ts";
import { setErrorPageHead, usePageHead } from "#web/shared/ui/canonical-url.ts";

const canonical = (): null | string =>
  document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null;

const markdown = (): null | string =>
  document.querySelector('link[type="text/markdown"]')?.getAttribute("href") ?? null;

const withQueryClient = () => {
  const client = new QueryClient();
  client.setQueryData(pageSeoQuery.queryKey, {});
  return ({ children }: PropsWithChildren) =>
    createElement(QueryClientProvider, { client }, children);
};

describe("usePageHead", () => {
  afterEach(() => {
    document.head.replaceChildren();
    vi.unstubAllEnvs();
  });

  it("points the shell served for any path to the open page", () => {
    document.head.innerHTML =
      '<link rel="canonical" href="https://hse.nalinor.dev/" /><meta property="og:url" content="https://hse.nalinor.dev/" />';
    const { rerender } = renderHook(
      ({ pathname }: { pathname: string }) => {
        usePageHead(pathname);
      },
      {
        initialProps: { pathname: "/algebra/04_sep23_determinant_properties" },
        wrapper: withQueryClient(),
      },
    );
    expect(canonical()).toBe("https://hse.nalinor.dev/algebra/04_sep23_determinant_properties/");
    rerender({ pathname: "/" });
    expect(canonical()).toBe("https://hse.nalinor.dev/");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      "https://hse.nalinor.dev/",
    );
  });

  it("clears noindex from 404.html and creates canonical and og:url after navigating to a real page", () => {
    document.head.innerHTML = '<meta name="robots" content="noindex" />';
    renderHook(
      () => {
        usePageHead("/");
      },
      { wrapper: withQueryClient() },
    );
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
    expect(canonical()).toBe("https://hse.nalinor.dev/");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      "https://hse.nalinor.dev/",
    );
  });

  it("keeps the link to the Markdown version of the open page and drops it on an error page", () => {
    vi.stubEnv("BASE_URL", "/pr-164/");
    document.head.innerHTML =
      '<link rel="canonical" href="https://hse.nalinor.dev/" /><link rel="alternate" type="text/markdown" href="https://hse.nalinor.dev/index.md" />';
    const { rerender } = renderHook(
      ({ pathname }: { pathname: string }) => {
        usePageHead(pathname);
      },
      { initialProps: { pathname: "/algebra/theory" }, wrapper: withQueryClient() },
    );
    expect(markdown()).toBe(`${globalThis.location.origin}/pr-164/algebra/theory.md`);
    setErrorPageHead();
    expect(markdown()).toBeNull();
    rerender({ pathname: "/calculus" });
    expect(markdown()).toBe(`${globalThis.location.origin}/pr-164/calculus.md`);
  });

  it("does nothing without the tags (dev server)", () => {
    renderHook(
      () => {
        usePageHead("/algebra");
      },
      { wrapper: withQueryClient() },
    );
    expect(canonical()).toBeNull();
  });
});
