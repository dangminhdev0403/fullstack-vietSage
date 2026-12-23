import {
  OpsTelegramAlertService,
  type OpsAlertPayload,
} from "../application/ops-telegram-alert.service";

jest.mock("../../../common/config/env.config", () => ({ loadAppConfig: jest.fn() }));

const configuredChatId = "-1000123456789";
const payload: OpsAlertPayload = {
  incidentId: "inc-test-target",
  severity: "P1",
  classification: "SYSTEM_FAILURE",
  flowKey: "front_desk.stay_ops",
  action: "check_in",
  routeTemplate: "/hotels/:id/stays",
  errorCode: "INTERNAL_SERVER_ERROR",
  releaseSha: "a".repeat(40),
  roleCode: "HOTEL_FRONTDESK",
  sampleRequestId: "req-test-00001",
  occurrenceCount: 2,
  affectedHotelIds: [],
};

describe("Ops Telegram alert chat binding", () => {
  it.each([
    [configuredChatId, "editMessageText", 17, true],
    ["-1000987654321", "sendMessage", undefined, false],
    [undefined, "sendMessage", undefined, false],
  ])(
    "routes a saved message from %s to the configured group",
    async (savedChatId, expectedMethod, expectedMessage, edited) => {
      const fetchImpl = jest.fn(async (_url: string, _init?: RequestInit) =>
        Response.json({ ok: true, result: { message_id: 123 } }),
      );
      const sender = new OpsTelegramAlertService(undefined, {
        chatId: configuredChatId,
        botToken: "123:test-only",
        fetchImpl,
        maxRetries: 1,
      });

      await expect(
        sender.sendOrUpdateAlert({
          ...payload,
          existingTelegramChatId: savedChatId,
          existingTelegramMessageId: "17",
        }),
      ).resolves.toMatchObject({ delivered: true, chatId: configuredChatId, edited });

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, init] = fetchImpl.mock.calls[0];
      expect(url.endsWith("/" + expectedMethod)).toBe(true);
      if (typeof init?.body !== "string") throw new Error("Expected a JSON request body");
      const body = JSON.parse(init.body);
      expect(body.chat_id).toBe(configuredChatId);
      expect(body.message_id).toBe(expectedMessage);
      expect(
        body.reply_markup.inline_keyboard
          .flat()
          .map((button: { callback_data: string }) => button.callback_data),
      ).toEqual([
        "prod_inc:inc-test-target:summary",
        "prod_inc:inc-test-target:repro:agy",
        "prod_inc:inc-test-target:repro:codex",
      ]);
    },
  );
});
