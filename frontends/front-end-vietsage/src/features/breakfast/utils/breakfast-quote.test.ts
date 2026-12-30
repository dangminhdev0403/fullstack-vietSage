import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Native Node TypeScript tests require explicit extensions.
import { quoteBreakfast } from "./breakfast-quote.ts";

const menu = [
  { id: "coffee", categoryType: "DRINK" as const, price: 30000 },
  { id: "pho", categoryType: "MAIN" as const, price: 80000 },
  { id: "set", categoryType: "COMBO" as const, price: 100000 },
];

test("two included breakfasts leave only two drinks to charge", () => {
  assert.deepEqual(quoteBreakfast(menu, { pho: 2, coffee: 2 }, 2, 0), {
    portions: 4,
    amount: 60000,
    includedAmount: 160000,
    includedPortions: 2,
  });
});

test("an upgrade and extra main are charged regardless of selection order", () => {
  const quantities = { pho: 2, set: 1 };
  const result = quoteBreakfast(menu, quantities, 2, 90000);
  assert.equal(result.amount, 90000);
  assert.deepEqual(quoteBreakfast([...menu].reverse(), quantities, 2, 90000), result);
  assert.equal(quoteBreakfast(menu, quantities, 0, 0).amount, 260000);
});
