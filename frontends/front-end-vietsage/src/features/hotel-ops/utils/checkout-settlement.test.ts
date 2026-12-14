import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node strip-types requires explicit extensions.
import { settleCheckout, settleUnpaidCheckout, checkoutErrorMessage, checkoutRemainingBalance, isFolioMissingRoomCharge } from "./checkout-settlement.ts";

function fixture() {
  const calls: string[] = [];
  return {
    calls,
    input: {
      folioId: "folio", amount: 500000, expectedBalanceAmount: 500000, autoMarkReady: true,
      issueInvoice: async () => { calls.push("invoice"); return { id: "invoice", balanceAmount: 500000 }; },
      confirmPayment: async (_id: string, _amount?: number) => { calls.push("payment"); return { invoice: { status: "PAID", balanceAmount: 0 } }; },
      checkOutStay: async () => { calls.push("checkout"); },
      markRoomReady: async () => { calls.push("ready"); },
    },
  };
}

test("failed direct checkout rejects and never attempts readiness", async () => {
  const f = fixture();
  await assert.rejects(settleCheckout({ ...f.input, folioId: undefined,
    checkOutStay: async () => { throw new Error("conflict"); },
  }), /conflict/);
  assert.deepEqual(f.calls, []);
});

test("invoice or payment failure never completes checkout", async () => {
  for (const operation of ["issueInvoice", "confirmPayment"] as const) {
    const f = fixture();
    await assert.rejects(settleCheckout({ ...f.input, [operation]: async () => { throw new Error("unavailable"); } }), /unavailable/);
    assert.ok(!f.calls.includes("ready"));
  }
});

test("changed authoritative balance is rejected before collecting money", async () => {
  const f = fixture();
  await assert.rejects(settleCheckout({ ...f.input, issueInvoice: async () => { f.calls.push("invoice"); return { id: "invoice", balanceAmount: 400000 }; } }), /CHECKOUT_BALANCE_CHANGED/);
  assert.deepEqual(f.calls, ["invoice"]);
});

test("a partial invoice cannot be reported as settled", async () => {
  const f = fixture();
  await assert.rejects(settleCheckout({ ...f.input,
    confirmPayment: async () => ({ invoice: { status: "ISSUED", balanceAmount: 100 } }),
  }), /CHECKOUT_NOT_SETTLED/);
  assert.ok(!f.calls.includes("ready"));
});

test("zero balance still requires confirmed invoice closure", async () => {
  const f = fixture();
  await settleCheckout({ ...f.input, amount: 0, expectedBalanceAmount: 0,
    issueInvoice: async () => ({ id: "invoice", balanceAmount: 0 }),
    confirmPayment: async (_id, amount) => {
      assert.equal(amount, undefined);
      return { invoice: { status: "PAID", balanceAmount: 0 } };
    },
  });
  assert.deepEqual(f.calls, ["ready"]);
});

test("readiness failure is reported separately after confirmed payment", async () => {
  const f = fixture();
  const result = await settleCheckout({ ...f.input, markRoomReady: async () => { throw new Error("conflict"); } });
  assert.equal(result.roomReady, false);
  assert.deepEqual(f.calls, ["invoice", "payment"]);
});

test("success requires invoice, payment, then readiness in order", async () => {
  const f = fixture();
  assert.equal((await settleCheckout(f.input)).roomReady, true);
  assert.deepEqual(f.calls, ["invoice", "payment", "ready"]);
  assert.ok(!checkoutErrorMessage(new Error("Prisma internal secret" )).includes("Prisma"));
});

for (const amount of [0, -1, 500001, 1, NaN, Infinity]) {
  test(`invalid entered amount ${amount} never issues invoice or changes checkout`, async () => {
    const f = fixture();
    await assert.rejects(settleCheckout({ ...f.input, amount }), /CHECKOUT_AMOUNT_MISMATCH/);
    assert.deepEqual(f.calls, []);
  });
}

test("a newly cleared balance still requires reconciliation before collecting stale amount", async () => {
  const f = fixture();
  await assert.rejects(settleCheckout({ ...f.input, issueInvoice: async () => {
    f.calls.push("invoice"); return { id: "invoice", balanceAmount: 0 };
  } }), /CHECKOUT_BALANCE_CHANGED/);
  assert.deepEqual(f.calls, ["invoice"]);
});


test("partial invoice balance includes prior deposits and later payments without double deduction", async () => {
  const f = fixture();
  const due = checkoutRemainingBalance({ invoice: { balanceAmount: "300000" }, total: 500000, deposits: 100000 });
  assert.equal(due, 300000);
  await settleCheckout({ ...f.input, amount: due, expectedBalanceAmount: due,
    issueInvoice: async () => { f.calls.push("invoice"); return { id: "invoice", balanceAmount: 300000 }; },
    confirmPayment: async (_id, amount) => { assert.equal(amount, 300000); f.calls.push("payment");
      return { invoice: { status: "PAID", balanceAmount: 0 } }; },
  });
  assert.deepEqual(f.calls, ["invoice", "payment", "ready"]);
});

test("fully paid invoice uses zero balance even when historical deposits differ from total", () => {
  assert.equal(checkoutRemainingBalance({ invoice: { balanceAmount: 0 }, total: 500000, deposits: 100000 }), 0);
});

test("preinvoice estimate remains available before any invoice exists", () => {
  assert.equal(checkoutRemainingBalance({ invoice: null, total: 500000, deposits: 100000 }), 400000);
});

test("missing invoice balance fails closed instead of estimating another payment", async () => {
  const f = fixture();
  const due = checkoutRemainingBalance({ invoice: {}, total: 500000, deposits: 100000 });
  await assert.rejects(settleCheckout({ ...f.input, amount: due, expectedBalanceAmount: due }), /CHECKOUT_AMOUNT_MISMATCH/);
  assert.deepEqual(f.calls, []);
});

test("allows checkout when the folio summary already includes the estimated room charge", () => {
  assert.equal(
    isFolioMissingRoomCharge({ items: [], folioTotal: 1_000_000, expectedRoomCharge: 1_000_000 }),
    false,
  );
  assert.equal(
    isFolioMissingRoomCharge({
      items: [],
      folioTotal: 300_000,
      expectedRoomCharge: 500_000,
      hasEstimatedRoomCharge: true,
    }),
    false,
  );
  assert.equal(
    isFolioMissingRoomCharge({
      items: [],
      folioTotal: 0,
      expectedRoomCharge: 500_000,
      hasEstimatedRoomCharge: true,
    }),
    false,
  );
  assert.equal(
    isFolioMissingRoomCharge({
      items: [],
      folioTotal: 300_000,
      expectedRoomCharge: 500_000,
      hasInvoice: true,
    }),
    false,
  );
  assert.equal(
    isFolioMissingRoomCharge({ items: [], folioTotal: 0, expectedRoomCharge: 1_000_000 }),
    true,
  );
});

test("checkoutErrorMessage unwraps nested NestJS GlobalExceptionFilter details and codes", () => {
  const nestedBalanceErr = {
    message: "Không thể phát hành hóa đơn",
    data: {
      status: 409,
      message: "CONFLICT",
      data: { detail: "CHECKOUT_BALANCE_CHANGED" },
    },
  };
  assert.match(checkoutErrorMessage(nestedBalanceErr), /Số dư hóa đơn đã thay đổi/);

  const activeServiceErr = {
    message: "BAD_REQUEST",
    data: {
      data: {
        detail: 'Yêu cầu dịch vụ "Nước suối" phòng 101 chưa được xử lý. Vui lòng xác nhận trạng thái phục vụ trước khi xuất hóa đơn.',
      },
    },
  };
  assert.match(checkoutErrorMessage(activeServiceErr), /Yêu cầu dịch vụ "Nước suối" phòng 101 chưa được xử lý/);
});

function unpaidFixture() {
  const calls: string[] = [];
  return {
    calls,
    input: {
      folioId: "folio",
      hasInvoice: false,
      hasPendingReconciliations: false,
      autoMarkReady: false,
      issueInvoice: async () => { calls.push("invoice"); return { id: "issued", balanceAmount: 8_100_000 }; },
      transferToReceivable: async () => { calls.push("transfer"); },
      markRoomReady: async () => { calls.push("ready"); },
    },
  };
}

test("unpaid checkout with upfront payment pays on the issued invoice before transferring the remainder", async () => {
  const f = unpaidFixture();
  await settleUnpaidCheckout({
    ...f.input,
    upfrontPayment: {
      amount: 3_000_000,
      confirm: async (invoiceId: string, amount: number) => { f.calls.push(`pay:${invoiceId}:${amount}`); },
    },
  });
  assert.deepEqual(f.calls, ["invoice", "pay:issued:3000000", "transfer"]);
});

test("unpaid checkout reuses an existing invoice for the upfront payment without re-issuing", async () => {
  const f = unpaidFixture();
  await settleUnpaidCheckout({
    ...f.input,
    hasInvoice: true,
    existingInvoiceId: "existing",
    upfrontPayment: {
      amount: 500_000,
      confirm: async (invoiceId: string, amount: number) => { f.calls.push(`pay:${invoiceId}:${amount}`); },
    },
  });
  assert.deepEqual(f.calls, ["pay:existing:500000", "transfer"]);
});

test("failed upfront payment never transfers the stay to receivable", async () => {
  const f = unpaidFixture();
  await assert.rejects(settleUnpaidCheckout({
    ...f.input,
    upfrontPayment: { amount: 1_000, confirm: async () => { throw new Error("payment failed"); } },
  }), /payment failed/);
  assert.deepEqual(f.calls, ["invoice"]);
});

test("unpaid checkout without upfront payment keeps the original transfer-only flow", async () => {
  const f = unpaidFixture();
  await settleUnpaidCheckout({ ...f.input, upfrontPayment: { amount: 0, confirm: async () => { f.calls.push("pay"); } } });
  assert.deepEqual(f.calls, ["invoice", "transfer"]);
});
