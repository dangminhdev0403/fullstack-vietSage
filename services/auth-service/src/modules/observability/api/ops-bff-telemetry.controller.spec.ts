import { HttpStatus } from "@nestjs/common";
import type { Request, Response } from "express";
import type { OpsTelemetryService } from "../application/ops-telemetry.service";
import { OpsBffTelemetryController } from "./ops-bff-telemetry.controller";

const validPayload = {
  requestId: "req-probe-012345",
  origin: "bff_validation",
  operation: "create_and_check_in_stay",
  method: "POST",
  routeTemplate: "/api/hotel-ops/hotels/:id/stays",
  status: 400,
  errorCode: "BFF_SCHEMA_UNRECOGNIZED_KEYS",
};

function createHarness(configuredToken?: string) {
  jest.replaceProperty(process, "env", {
    ...process.env,
    OPS_TELEMETRY_INGEST_TOKEN: configuredToken,
  });
  const record = jest.fn();
  const recordIngress = jest.fn().mockResolvedValue(undefined);
  const controller = new OpsBffTelemetryController({
    recordHttpOutcomeNonBlocking: record,
    recordNginxIngress: recordIngress,
  } as unknown as OpsTelemetryService);
  const request = {} as Request & { __opsTelemetryRecorded?: boolean };
  const end = jest.fn();
  const status = jest.fn(() => ({ end }));
  const response = { status } as unknown as Response;
  return { controller, record, recordIngress, request, response, status, end };
}

afterEach(() => jest.restoreAllMocks());

describe("OpsBffTelemetryController", () => {
  it("returns 404 and suppresses its own telemetry when the intake is disabled", () => {
    const { controller, request, response, status, end, record } = createHarness();

    controller.ingest(undefined, validPayload, request, response);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(end).toHaveBeenCalledTimes(1);
    expect(request.__opsTelemetryRecorded).toBe(true);
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects missing or incorrect credentials before validating the body", () => {
    const { controller, request, response, status, record } = createHarness("test-ingress-secret");

    controller.ingest(undefined, validPayload, request, response);
    controller.ingest("wrong-ingress-secret", null, request, response);

    expect(status.mock.calls).toEqual([[HttpStatus.UNAUTHORIZED], [HttpStatus.UNAUTHORIZED]]);
    expect(record).not.toHaveBeenCalled();
  });

  it("forwards authenticated schema defects with the same correlation ID", () => {
    const token = "test-ingress-secret";
    const { controller, request, response, status, end, record } = createHarness(token);

    controller.ingest(token, validPayload, request, response);

    expect(record).toHaveBeenCalledWith({
      requestId: validPayload.requestId,
      method: "POST",
      url: validPayload.routeTemplate,
      action: validPayload.operation,
      statusCode: HttpStatus.BAD_REQUEST,
      isBffSchemaDefect: true,
      errorCode: "BFF_SCHEMA_UNRECOGNIZED_KEYS",
    });
    expect(status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
    expect(end).toHaveBeenCalledTimes(1);
    expect(request.__opsTelemetryRecorded).toBe(true);
  });

  it("normalizes a BFF-generated 500 to its stable incident code", () => {
    const token = "test-ingress-secret";
    const { controller, request, response, status, record } = createHarness(token);

    controller.ingest(
      token,
      { ...validPayload, origin: "bff_unhandled", status: 500, errorCode: "HTTP_500" },
      request,
      response,
    );

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: validPayload.requestId,
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        isBffSchemaDefect: false,
        errorCode: "INTERNAL_SERVER_ERROR",
      }),
    );
    expect(status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
  });

  it.each([
    { origin: "bff_upstream" },
    { errorCode: "VALIDATION_ERROR" },
    { routeTemplate: "/api/hotel-ops/hotels/sensitive-value/stays" },
    { routeTemplate: "/api/guest/requests" },
    { body: "private content" },
  ])("rejects unsupported origin, schema error or non-allowlisted metadata (%j)", (override) => {
    const token = "test-ingress-secret";
    const { controller, request, response, status, record } = createHarness(token);

    controller.ingest(token, { ...validPayload, ...override }, request, response);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(record).not.toHaveBeenCalled();
  });
});

describe("Nginx ingress intake", () => {
  const valid = {
    eventId: "e".repeat(32),
    requestId: "req-test-nginx-504",
    routeTemplate: "/api/:route",
    status: 504,
  };

  it("requires authorization, validates the fixed route, and acknowledges only after recording", async () => {
    const token = "test-ingress-secret";
    const { controller, request, response, status, recordIngress } = createHarness(token);
    await controller.ingestNginx("invalid", valid, request, response);
    await controller.ingestNginx(
      token,
      { ...valid, routeTemplate: "/api/raw-user-value" },
      request,
      response,
    );
    await controller.ingestNginx(token, { ...valid, status: 413 }, request, response);
    await controller.ingestNginx(token, valid, request, response);
    expect(status.mock.calls).toEqual([
      [HttpStatus.UNAUTHORIZED],
      [HttpStatus.BAD_REQUEST],
      [HttpStatus.BAD_REQUEST],
      [HttpStatus.NO_CONTENT],
    ]);
    expect(recordIngress).toHaveBeenCalledTimes(1);
    expect(recordIngress).toHaveBeenCalledWith(valid);
    expect(request.__opsTelemetryRecorded).toBe(true);
  });

  it("returns retryable status when the incident cannot be persisted", async () => {
    const token = "test-ingress-secret";
    const { controller, request, response, status, recordIngress } = createHarness(token);
    recordIngress.mockRejectedValueOnce(new Error("test DB unavailable"));
    await controller.ingestNginx(token, valid, request, response);
    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
