import type { BreakfastMenuItem } from "../types/breakfast-contract";

export function quoteBreakfast(
  menu: Array<Pick<BreakfastMenuItem, "id" | "price" | "categoryType">>,
  quantities: Record<string, number>,
  allowance: number,
  includedValue: number,
) {
  let portions = 0;
  let amount = 0;
  let includedAmount = 0;
  let includedPortions = 0;
  for (const item of [...menu].sort((a, b) => b.price - a.price)) {
    const quantity = quantities[item.id] ?? 0;
    portions += quantity;
    amount += item.price * quantity;
    if (item.price > 0 && (item.categoryType === "MAIN" || item.categoryType === "COMBO")) {
      const covered = Math.min(allowance - includedPortions, quantity);
      includedPortions += covered;
      includedAmount += covered * Math.min(includedValue || item.price, item.price);
    }
  }
  return { portions, amount: amount - includedAmount, includedAmount, includedPortions };
}
