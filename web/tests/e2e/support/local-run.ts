import { languageId } from "@iamnalinor/better-judge/contract";
import { createRunner } from "@iamnalinor/better-judge/runner";

// Exercise the published runner under the actual page policy without a contest session.
export const runLocal = async (assetsBaseUrl: string) => {
  const runner = createRunner({ assetsBaseUrl });
  try {
    return await runner.run({
      language: {
        id: languageId("1"),
        name: "C",
        shortName: "gcc",
        toolchain: { family: "c", kind: "gcc" },
      },
      limits: { memoryBytes: 128 * 1024 * 1024, timeMs: 2000 },
      source: '#include <stdio.h>\nint main(void) { puts("42"); }',
      tests: [{ id: "sample", input: "", expected: "42\n" }],
    });
  } finally {
    runner.dispose();
  }
};
