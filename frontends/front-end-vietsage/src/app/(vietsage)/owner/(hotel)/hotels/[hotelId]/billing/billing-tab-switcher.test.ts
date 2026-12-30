import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.join(
  process.cwd(),
  "src/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/billing/page.tsx"
);

const switcherPath = path.join(
  process.cwd(),
  "src/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/billing/billing-tab-switcher.tsx"
);

test("BillingTabSwitcher composition seam refactoring contract", async (t) => {
  const pageCode = fs.readFileSync(pagePath, "utf-8");
  const switcherCode = fs.readFileSync(switcherPath, "utf-8");

  await t.test("OwnerBillingPage redirects legacy billing links into Báo cáo & Phân tích", () => {
    assert.ok(
      pageCode.includes("redirect("),
      "OwnerBillingPage must redirect legacy /billing traffic to /reports"
    );
    assert.ok(
      pageCode.includes("/reports?tab="),
      "OwnerBillingPage must redirect to /owner/hotels/:hotelId/reports?tab=..."
    );
  });

  await t.test("BillingTabSwitcher renders only Đối soát VietSage tabs (deposits & saas)", () => {
    assert.equal(
      switcherCode.includes("ReactNode"),
      false,
      "BillingTabSwitcher must not use ReactNode props"
    );
    assert.ok(
      switcherCode.includes("OwnerBookingDepositsClient"),
      "BillingTabSwitcher must import and render OwnerBookingDepositsClient"
    );
    assert.ok(
      switcherCode.includes("OwnerSaasBillingClient"),
      "BillingTabSwitcher must import and render OwnerSaasBillingClient"
    );
    assert.equal(
      switcherCode.includes("BillingReceivablesTableClient"),
      false,
      "BillingTabSwitcher must not render removed BillingReceivablesTableClient"
    );
    assert.equal(
      switcherCode.includes("HotelExpensesClient"),
      false,
      "BillingTabSwitcher must not render removed HotelExpensesClient"
    );
  });
});
