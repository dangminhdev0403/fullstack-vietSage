import { type ArgumentsHost, HttpException } from "@nestjs/common";
import { GlobalExceptionFilter } from "../../../common/filters/global-exception.filter";
import type { AppLogger } from "../../../common/logging/app-logger.service";
import type { OpsTelemetryService } from "../application/ops-telemetry.service";
import { deriveFlowKey, sanitizeRouteTemplate } from "../domain/telemetry-sanitizer";

describe("operational telemetry privacy", () => {
  it("prefers the registered route over the request URL", () => {
    expect(
      sanitizeRouteTemplate("/somewhere/name%40example.test?token=private", {
        path: "/somewhere/:entryId",
      }),
    ).toBe("/somewhere/:entryId");
  });

  it.each([
    ["/downloads/name%40example.test?key=private#fragment", "/unknown"],
    ["/hotels/name%40example.test/tokens/personal-slug", "/hotels/:hotelId"],
    [
      "/api/v1/hotels/example/stays/person%2Fencoded/unknown?guest=private#fragment",
      "/api/v1/hotels/:hotelId/stays/:stayId",
    ],
    [
      "/api/owner/hotels/private-hotel/channel-manager/direct-booking/media/file%40example.test",
      "/api/owner/hotels/:hotelId/channel-manager/direct-booking/media",
    ],
  ])("maps an unmatched request path to a fixed template (%s)", (raw, expected) => {
    expect(sanitizeRouteTemplate(raw)).toBe(expected);
    expect(sanitizeRouteTemplate(expected)).toBe(expected);
  });

  it("preserves the debt transfer flow for the real bulk route", () => {
    const route = sanitizeRouteTemplate(
      "/hotels/opaque-hotel/reports/revenue-book/debt-carryover/bulk?token=never-store",
    );
    expect(route).toBe("/hotels/:hotelId/reports/revenue-book/debt-carryover/bulk");
    expect(deriveFlowKey("POST", route)).toBe("revenue_book.debt_defer");
  });

  it.each([
    ["Alice person private ref", "ALICE_PERSON_PRIVATE_REF", "HTTP_500"],
    [
      "PRISMA_CLIENT_INITIALIZATION_ERROR",
      "PRISMA_CLIENT_INITIALIZATION_ERROR",
      "PRISMA_CLIENT_INITIALIZATION_ERROR",
    ],
  ])(
    "emits only stable allowed operational error codes",
    (exceptionCode, apiCode, telemetryCode) => {
      const request = {
        requestId: "request-privacy-1",
        method: "POST",
        originalUrl: "/hotels/opaque/stays/guest%40example.test?ticket=private",
        route: { path: "/hotels/:hotelId/stays/:stayId" },
        headers: {},
      };
      const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      const host = {
        switchToHttp: () => ({
          getRequest: () => request,
          getResponse: () => response,
        }),
      } as unknown as ArgumentsHost;
      const record = jest.fn();
      const logger = { warn: jest.fn(), error: jest.fn() } as unknown as AppLogger;
      const telemetry = { recordHttpOutcomeNonBlocking: record } as unknown as OpsTelemetryService;

      new GlobalExceptionFilter(logger, telemetry).catch(
        new HttpException({ code: exceptionCode, message: "Unchanged restricted detail" }, 500),
        host,
      );

      expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ message: apiCode }));
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "/hotels/:hotelId/stays/:stayId",
          statusCode: 500,
          errorCode: telemetryCode,
        }),
      );
      expect(JSON.stringify(record.mock.calls)).not.toMatch(/guest%40|ticket=|restricted detail/);
    },
  );
});
