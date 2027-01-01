import { Test } from "@nestjs/testing";
import {
  TELEGRAM_MARKETPLACE_DELEGATE,
  TELEGRAM_PAIRING_DELEGATE,
} from "../api/telegram-webhook.controller";
import { TelegramNotificationService } from "./telegram-notification.service";
import { TelegramPollingService } from "./telegram-polling.service";

describe("Telegram polling ownership", () => {
  const originalEnv = process.env;
  const telegram = { callTelegram: jest.fn<Promise<unknown>, [string, unknown]>() };
  let service: TelegramPollingService;

  beforeEach(async () => {
    process.env = { ...originalEnv, TELEGRAM_BOT_TOKEN: "123:mock" };
    delete process.env.TELEGRAM_POLLING;
    telegram.callTelegram.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        TelegramPollingService,
        { provide: TelegramNotificationService, useValue: telegram },
        { provide: TELEGRAM_PAIRING_DELEGATE, useValue: {} },
        { provide: TELEGRAM_MARKETPLACE_DELEGATE, useValue: {} },
      ],
    }).compile();
    service = module.get(TelegramPollingService);
  });

  afterEach(() => {
    service.onModuleDestroy();
    process.env = originalEnv;
  });

  it.each(["development", "production"])(
    "does not consume shared updates by default in %s",
    async (environment) => {
      process.env.NODE_ENV = environment;
      await service.onModuleInit();
      expect(telegram.callTelegram).not.toHaveBeenCalled();
    },
  );

  it("honors the explicit off switch in development", async () => {
    process.env.NODE_ENV = "development";
    process.env.TELEGRAM_POLLING = "false";
    await service.onModuleInit();
    expect(telegram.callTelegram).not.toHaveBeenCalled();
  });

  it("leaves an existing webhook receiver intact even when polling is enabled", async () => {
    process.env.TELEGRAM_POLLING = "true";
    telegram.callTelegram.mockResolvedValue({ result: { url: "https://example.test/webhook" } });
    await service.onModuleInit();
    expect(telegram.callTelegram).toHaveBeenCalledTimes(1);
    expect(telegram.callTelegram).toHaveBeenCalledWith("getWebhookInfo", {});
  });

  it("starts only after explicit opt-in and confirmation that no webhook exists", async () => {
    process.env.TELEGRAM_POLLING = "true";
    telegram.callTelegram
      .mockResolvedValueOnce({ result: { url: "" } })
      .mockImplementation(() => new Promise(() => {}));
    await service.onModuleInit();
    expect(telegram.callTelegram.mock.calls.map(([method]) => method)).toEqual([
      "getWebhookInfo",
      "getUpdates",
    ]);
  });
});
