import { expect, test } from "bun:test";

import { readableLabel } from "../../../src/chat/tools/block-label";

const placeholder = (block_kind: string, doc_id: string) => ({
  block_kind,
  doc_id,
  title: `${block_kind} (${doc_id})`,
});

test("an untitled block is named by its kind and a readable document, never a slug", () => {
  expect(readableLabel(placeholder("problem", "13_dec04_sets"))).toBe("Задача, лекция 13");
  expect(readableLabel(placeholder("definition", "theory"))).toBe("Определение, теория курса");
  expect(readableLabel(placeholder("remark", "program"))).toBe("Замечание, программа курса");
  expect(readableLabel(placeholder("ticket", "colloq1"))).toBe("Билет, подготовка к коллоквиуму 1");
  expect(readableLabel(placeholder("problem", "kr2"))).toBe("Задача, подготовка к КР 2");
  expect(readableLabel(placeholder("problem", "quiz_limits"))).toBe("Задача, подготовка к квизу");
  expect(readableLabel({ block_kind: "theorem", doc_id: "theory", title: "Теорема Безу" })).toBe(
    "Теорема Безу",
  );
});
