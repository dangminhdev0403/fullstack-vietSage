import { ZaloNotificationService } from "../application/zalo-notification.service";

describe("Zalo notifications", () => {
  const original = process.env;
  const api = new ZaloNotificationService();
  const request = jest.fn();
  beforeEach(() => {
    process.env = { ...original, VIETRADAR_ZALO_TOKEN: "1:mock", VIETRADAR_ZALO_GROUP_ID: "sales" };
    jest.spyOn(globalThis, "fetch").mockImplementation(request);
  });
  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
    request.mockReset();
  });

  it("binds a batch to the configured group and requires acknowledgement", async () => {
    request.mockResolvedValue(Response.json({ ok: true, result: { message_id: "receipt" } }));
    const target = api.destinationHash()!;
    expect(await api.sendSummary("test", target)).toEqual({ state: "SENT", messageId: "receipt" });
    expect(request).toHaveBeenCalledWith(
      "https://bot-api.zaloplatforms.com/bot1:mock/sendMessage",
      expect.objectContaining({
        redirect: "error",
        method: "POST",
        body: JSON.stringify({ chat_id: "sales", text: "test" }),
      }),
    );
    process.env.VIETRADAR_ZALO_GROUP_ID = "other";
    expect((await api.sendSummary("test", target)).state).toBe("BLOCKED");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("blocks missing credentials and oversized summaries", async () => {
    expect((await api.sendSummary("a".repeat(2001), api.destinationHash()!)).state).toBe("BLOCKED");
    delete process.env.VIETRADAR_ZALO_TOKEN;
    expect((await api.sendSummary("test", "hash")).state).toBe("BLOCKED");
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [422, "BLOCKED"],
    [429, "BLOCKED"],
    [401, "BLOCKED"],
    [403, "RETRY"],
  ])("checks Zalo business error %s even with HTTP 200", async (code, state) => {
    request.mockResolvedValue(
      Response.json({ ok: false, error_code: code, description: "private" }),
    );
    expect(await api.sendSummary("test", api.destinationHash()!)).toEqual({
      state,
      reason: "ZALO_" + code,
    });
  });
  it("does not echo provider URLs or replay an uncertain send", async () => {
    request
      .mockRejectedValueOnce(new Error("secret url"))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    for (let i = 0; i < 2; i++) {
      expect(await api.sendSummary("test", api.destinationHash()!)).toEqual({
        state: "REVIEW",
        reason: "UNKNOWN_DELIVERY",
      });
    }
  });
});
