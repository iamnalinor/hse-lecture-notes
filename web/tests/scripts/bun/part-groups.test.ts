import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { pageGroups } from "../../../scripts/part-groups.ts";

test("the theory build rejects duplicate topic ids and reports both sources", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "part-groups-"));
  const content = pathToFileURL(`${dir}/`);
  try {
    await Bun.write(
      new URL("program/topics.yaml", content),
      "algebra: [{id: matrices, title: Одна}, {id: matrices, title: Другая}]\n",
    );
    const page = {
      name: "Теория",
      route: "algebra/theory",
      description: "",
      crumbs: [],
      image: "site",
      pdf: undefined,
      source: "theory/algebra.md",
    } as const;
    await expect(pageGroups(page, [], content)).rejects.toThrow(
      /matrices.*algebra\[0\].*algebra\[1\]/u,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
