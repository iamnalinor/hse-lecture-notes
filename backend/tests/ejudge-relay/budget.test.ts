import { expect, test } from "bun:test";

import { RelayBudget } from "../../src/ejudge-relay/budget";

test("traffic is cumulative and the byte at the limit is allowed", () => {
  const budget = new RelayBudget();
  expect(budget.charge(16 * 1024 * 1024 - 1)).toBe(true);
  expect(budget.charge(1)).toBe(true);
  expect(budget.charge(1)).toBe(false);
  expect(budget.bytes).toBe(16 * 1024 * 1024);
});

test("in-flight writes count toward the byte and frame queue limits until written", () => {
  const budget = new RelayBudget();
  expect(budget.enqueue(1024 * 1024)).toBe(true);
  expect(budget.enqueue(1)).toBe(false);
  budget.written(1024 * 1024);
  for (let i = 0; i < 256; i++) {
    expect(budget.enqueue(1)).toBe(true);
  }
  expect(budget.enqueue(1)).toBe(false);
  budget.written(1);
  expect(budget.enqueue(1)).toBe(true);
});
