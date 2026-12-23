import { createHmac } from "node:crypto";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import type { Request, Response as ExpressResponse } from "express";
import type { PrismaService } from "../../../prisma/prisma.service";
import type { DirectBookingPublicService } from "../../direct-booking/direct-booking-public";
import { SePayWebhookController } from "../api/sepay-webhook.controller";
import { SePayPaymentReconciliationService } from "../application/sepay-payment-reconciliation.service";

const webhook = {
  id: 123,
  gateway: "TST",
  accountNumber: "000123",
  transactionDate: "2026-12-21 12:34:56",
  code: "vsb2612229f1a",
  transferType: "in",
  transferAmount: 3000,
  referenceCode: "AB123",
  content: "VSB261222AAAA",
};
const stamp = () => String(Math.floor(Date.now() / 1000));
const key = "synthetic-webhook-signature-fixture";
function sign(raw: Buffer, time: string) {
  return (
    "sha256=" +
    createHmac("sha256", key)
      .update(time + ".")
      .update(raw)
      .digest("hex")
  );
}
function setup() {
  const confirmSePay = jest.fn().mockResolvedValue(true);
  const findFirst = jest.fn().mockResolvedValue({ createdAt: new Date(Date.now() - 60_000) });
  const findMany = jest.fn().mockResolvedValue([]);
  const service = new SePayPaymentReconciliationService(
    { directBookingHold: { findFirst }, sePayEvent: { findMany } } as unknown as PrismaService,
    { confirmSePay } as unknown as DirectBookingPublicService,
  );
  const controller = new SePayWebhookController(service);
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  function send(body = webhook, time = stamp(), badSignature = false) {
    const rawBody = Buffer.from(JSON.stringify(body, null, 2));
    const signature = sign(badSignature ? Buffer.from(JSON.stringify(body)) : rawBody, time);
    return controller.receive(
      { rawBody, is: () => true } as unknown as Request,
      signature,
      time,
      body,
      response as unknown as ExpressResponse,
    );
  }
  return { service, send, response, confirmSePay, findMany, findFirst };
}

function page(n: number, hasMore: boolean) {
  return Response.json({
    status: "success",
    data: [
      {
        id: "aaaabbbb-3333-4444-8555-00000000000" + n,
        transaction_date: webhook.transactionDate,
        account_number: "000123",
        bank_brand_name: "Test Bank",
        transfer_type: "in",
        amount_in: 3000,
        amount_out: 0,
        reference_number: 0,
        code: webhook.code,
      },
    ],
    meta: { pagination: { current_page: n, has_more: hasMore } },
  });
}

describe("SePay transport", () => {
  const original = process.env;
  beforeEach(() => {
    process.env = {
      ...original,
      SEPAY_ENV: "sandbox",
      NODE_ENV: "test",
      SEPAY_WEBHOOK_SECRET: key,
      SEPAY_API_TOKEN: "synthetic-api-fixture",
    };
  });
  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
  });

  it("checks the original bytes and returns the stored verdict without a response envelope", async () => {
    const { send, response, confirmSePay } = setup();
    await send();
    expect(confirmSePay).toHaveBeenCalledWith({
      code: "VSB-261222-9F1A",
      amount: 3000,
      bank: "TST",
      account: "000123",
      receivedAt: new Date("2026-12-21T05:34:56Z"),
      reference: "AB123",
      eventId: "sandbox:webhook:123",
    });
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ success: true });
    confirmSePay.mockResolvedValueOnce(false);
    await send({ ...webhook, transferType: "out" });
    expect(confirmSePay).toHaveBeenLastCalledWith(expect.objectContaining({ code: "" }));
    expect(response.json).toHaveBeenLastCalledWith({ success: false });
  });
  it("extracts the booking code from transaction content when the provider code field is empty", async () => {
    const { send, confirmSePay } = setup();
    await send({ ...webhook, code: "VSB2612229", content: "VSB261222AAAA" });
    expect(confirmSePay).toHaveBeenCalledWith(expect.objectContaining({ code: "VSB-261222-AAAA" }));
  });
  it("rejects missing credentials, changed bytes, expired or future timestamps and wrong environments", async () => {
    const { send, confirmSePay } = setup();
    await expect(send(webhook, stamp(), true)).rejects.toThrow(UnauthorizedException);
    for (const diff of [-305, 305]) {
      await expect(send(webhook, String(Number(stamp()) + diff))).rejects.toThrow(
        UnauthorizedException,
      );
    }
    process.env.SEPAY_ENV = "production";
    await expect(send()).rejects.toThrow(UnauthorizedException);
    process.env.SEPAY_ENV = "sandbox";
    process.env.SEPAY_WEBHOOK_SECRET = "";
    await expect(send()).rejects.toThrow(UnauthorizedException);
    expect(confirmSePay).not.toHaveBeenCalled();
  });
  it("rejects invalid bank dates and fractional values before reconciliation", async () => {
    const { send, confirmSePay } = setup();
    await expect(send({ ...webhook, transactionDate: "2026-02-31 12:00:00" })).rejects.toThrow(
      BadRequestException,
    );
    await expect(send({ ...webhook, transferAmount: 0.5 })).rejects.toThrow(BadRequestException);
    expect(confirmSePay).not.toHaveBeenCalled();
  });
  it("never acknowledges a DB failure", async () => {
    const { send, response, confirmSePay } = setup();
    confirmSePay.mockRejectedValueOnce(new Error("DB offline"));
    await expect(send()).rejects.toThrow("DB offline");
    expect(response.json).not.toHaveBeenCalled();
  });
  it("reads all pages of the bounded sandbox window and skips persisted API ids", async () => {
    const { service, confirmSePay, findMany } = setup();
    const fetchMock = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(page(1, true))
      .mockResolvedValueOnce(page(2, false));
    findMany.mockResolvedValueOnce([{ id: "sandbox:api:aaaabbbb-3333-4444-8555-000000000001" }]);
    await service.pollActiveHolds();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const requestUrl = fetchMock.mock.calls[1][0];
    const url = new URL(
      typeof requestUrl === "string"
        ? requestUrl
        : requestUrl instanceof URL
          ? requestUrl.href
          : requestUrl.url,
    );
    expect(url.origin).toBe("https://userapi-sandbox.sepay.vn");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("transaction_date_from")).toBeTruthy();
    expect(url.searchParams.get("transaction_date_to")).toBeTruthy();
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      redirect: "error",
      headers: { Authorization: "Bearer synthetic-api-fixture" },
    });
    expect(confirmSePay).toHaveBeenCalledTimes(1);
    expect(confirmSePay).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "sandbox:api:aaaabbbb-3333-4444-8555-000000000002",
        reference: null,
        receivedAt: new Date("2026-12-21T05:34:56Z"),
        amount: 3000,
        code: "VSB-261222-9F1A",
      }),
    );
  });
  it("respects Retry-After and skips inactive holds and mismatched production configuration", async () => {
    const { service, findFirst } = setup();
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response("", {
        status: 429,
        headers: { "retry-after": "120" },
      }),
    );
    process.env.NODE_ENV = "production";
    await service.pollActiveHolds();
    expect(findFirst).not.toHaveBeenCalled();
    process.env.NODE_ENV = "test";
    findFirst.mockResolvedValueOnce(null);
    await service.pollActiveHolds();
    expect(fetchMock).not.toHaveBeenCalled();
    await service.pollActiveHolds();
    await service.pollActiveHolds();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
