import { describe, expect, it } from "vitest";

import { offlineDocKind } from "#web/domain/offline-kind.ts";

describe("offlineDocKind", () => {
  it("recognizes legal documents by their section rather than their slug", () => {
    expect(offlineDocKind("popatkus", "legal")).toBe("legal");
    expect(offlineDocKind("popatkus")).toBe("notes");
  });
  it.each([
    ["kr1", "prep"],
    ["colloq1", "prep"],
    ["theory", "theory"],
    ["program", "program"],
    ["04_sep23_determinant_properties", "notes"],
  ])("%s → %s", (doc, kind) => {
    expect(offlineDocKind(doc)).toBe(kind);
  });
});
