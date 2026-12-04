import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { Component as ProgramPage } from "#web/features/program/page.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("program page", () => {
  it("throws a 404 for the router when the course has no program page", () => {
    // React logs the error thrown during render; the router's error boundary handles it in the app
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      renderWithApp(
        <Routes>
          <Route element={<ProgramPage />} path=":course/program" />
        </Routes>,
        {
          route: "/algebra/program",
          catalog: {
            lectures: { algebra: [] },
            legal: { documents: [], groups: [] },
            preps: {},
            programs: ["discrete"],
          },
        },
      ),
    ).toThrow(expect.objectContaining({ status: 404 }));
    consoleError.mockRestore();
  });
});
