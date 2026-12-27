import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  collectChatSuggestions,
  lecturesWithoutQuestions,
} from "../../../scripts/chat-suggestions.ts";
import cases from "../../support/chat-suggestion-cases.json";

const writeText = (directory: string, name: string, text: string): void => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- temp fixture directory
  writeFileSync(path.join(directory, name), text, "utf8");
};

const qs = (prefix: string, count: number): string =>
  Array.from({ length: count }, (_, index) => `  - "${prefix} ${String(index)}"\n`).join("");

const six = (prefix: string): string => qs(prefix, 6);
const fifteen = (prefix: string): string => qs(prefix, 15);

const withRepo = (run: (repo: string) => void): void => {
  const repo = mkdtempSync(path.join(tmpdir(), "chat-suggestions-"));
  try {
    for (const dir of [
      "chat-suggestions",
      "notes/algebra",
      "prep/algebra",
      "theory",
      "legal",
      "pud",
    ]) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- temp fixture directory
      mkdirSync(path.join(repo, dir), { recursive: true });
    }
    writeText(path.join(repo, "notes/algebra"), "01_a.md", "x");
    writeText(path.join(repo, "prep/algebra"), "kr1.md", "x");
    writeText(path.join(repo, "theory"), "algebra.md", "x");
    writeText(path.join(repo, "legal"), "popatkus.md", "x");
    writeText(path.join(repo, "pud"), "algebra.yaml", "x");
    writeText(path.join(repo, "pud"), "intro-prog.yaml", "x");
    writeText(path.join(repo, "chat-suggestions"), "home.yaml", `questions:\n${fifteen("home")}`);
    run(repo);
  } finally {
    rmSync(repo, { force: true, recursive: true });
  }
};

test("collects flat keys for home, course, notes, prep, theory, legal, and syllabi", () => {
  withRepo((repo) => {
    writeText(
      path.join(repo, "chat-suggestions"),
      "algebra.yaml",
      `course:\n${fifteen("c")}docs:\n  01_a:\n${six("l").replaceAll("  -", "    -")}  kr1:\n${six("k").replaceAll("  -", "    -")}  theory:\n${six("t").replaceAll("  -", "    -")}`,
    );
    writeText(
      path.join(repo, "chat-suggestions"),
      "legal.yaml",
      `course:\n${fifteen("lg")}docs:\n  popatkus:\n${qs("p", 3).replaceAll("  -", "    -")}`,
    );
    writeText(
      path.join(repo, "chat-suggestions"),
      "programs.yaml",
      `course:\n${fifteen("s")}docs:\n  algebra:\n${six("a").replaceAll("  -", "    -")}  intro-prog:\n${six("i").replaceAll("  -", "    -")}`,
    );
    const data = collectChatSuggestions(repo);
    expect(Object.keys(data).toSorted((left, right) => left.localeCompare(right))).toEqual([
      "@home",
      "algebra",
      "algebra/01_a",
      "algebra/kr1",
      "algebra/theory",
      "legal",
      "legal/popatkus",
      "programs",
      "programs/algebra",
      "programs/intro-prog",
    ]);
    expect(data["algebra/01_a"]?.[0]).toBe("l 0");
  });
});

test("rejects invalid question lists and missing pages", () => {
  withRepo((repo) => {
    const invalidBodies = [
      `course:\n${qs("c", 2)}`,
      `course:\n${fifteen("c").replace('"c 1"', '"c 0"')}`,
      `course:\n${fifteen("x".repeat(120))}`,
      `course:\n${fifteen("c")}docs:\n  missing:\n${six("m").replaceAll("  -", "    -")}`,
    ];
    for (const body of invalidBodies) {
      writeText(path.join(repo, "chat-suggestions"), "algebra.yaml", body);
      expect(() => collectChatSuggestions(repo)).toThrow();
    }
  });
});

test("rejects an unknown course", () => {
  withRepo((repo) => {
    writeText(path.join(repo, "chat-suggestions"), "physics.yaml", `course:\n${fifteen("c")}`);
    expect(() => collectChatSuggestions(repo)).toThrow(/no course notes\/physics\//u);
  });
});

test("accepts any question count from three upwards", () => {
  withRepo((repo) => {
    writeText(path.join(repo, "chat-suggestions"), "home.yaml", `questions:\n${qs("home", 4)}`);
    writeText(path.join(repo, "chat-suggestions"), "algebra.yaml", `course:\n${qs("c", 9)}`);
    writeText(
      path.join(repo, "chat-suggestions"),
      "programs.yaml",
      `course:\n${fifteen("s")}docs:\n  algebra:\n${six("a").replaceAll("  -", "    -")}`,
    );
    const data = collectChatSuggestions(repo);
    expect(data["@home"]).toHaveLength(4);
    expect(data["algebra"]).toHaveLength(9);
  });
});

test("judges the shared question lists as the schema does", () => {
  withRepo((repo) => {
    for (const { name, questions, valid } of cases.lists) {
      const lines = questions.map((question) => `  - ${JSON.stringify(question)}`);
      writeText(
        path.join(repo, "chat-suggestions"),
        "home.yaml",
        `questions:\n${lines.join("\n")}\n`,
      );
      if (valid) {
        expect(() => collectChatSuggestions(repo), name).not.toThrow();
      } else {
        expect(() => collectChatSuggestions(repo), name).toThrow();
      }
    }
  });
});

test("includes the YAML file name in syntax error messages", () => {
  withRepo((repo) => {
    writeText(path.join(repo, "chat-suggestions"), "algebra.yaml", "course:\n  - [unclosed\n");
    expect(() => collectChatSuggestions(repo)).toThrow(/algebra\.yaml:/u);
  });
});

test("names the lectures that have no questions, and asks nothing of other pages", () => {
  withRepo((repo) => {
    writeText(
      path.join(repo, "chat-suggestions"),
      "algebra.yaml",
      `course:\n${fifteen("c")}docs:\n  01_a:\n${six("l").replaceAll("  -", "    -")}`,
    );
    writeText(path.join(repo, "notes/algebra"), "02_b.md", "x");
    expect(lecturesWithoutQuestions(collectChatSuggestions(repo), repo)).toEqual(["algebra/02_b"]);
  });
});

test("validates the real repository content/chat-suggestions/*.yaml", () => {
  const data = collectChatSuggestions();
  expect(data["@home"]?.length).toBeGreaterThanOrEqual(3);
  expect(data["algebra"]?.length).toBeGreaterThanOrEqual(3);
});
