import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import type { Request } from "express";
import { publicMatcher } from "../../../common/config/routes.config";
import { RequestContext } from "../../../common/logging/request-context";
import { REQUIRED_ACTIVE_ROLE_KEY } from "../../../shared/decorators/require-active-role.decorator";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";
import { AuthorizationGuard } from "../../../shared/guard/authorization.guard";
import type { AuthorizationService } from "../../identity/identity-public";
import { classifyOperationalOutcome } from "../domain/incident-classifier";

describe("Case #4 Regression: RBAC TENANT_OWNER vs HOTEL_FRONTDESK", () => {
  const OWNER_PERMS = new Set([
    "hotel.reservations.view",
    "hotel.channels.view",
    "hotel.channels.manage",
  ]);
  const FRONTDESK_PERMS = new Set(["hotel.reservations.view"]);

  let authzService: {
    checkUserBusinessPermission: jest.Mock;
    checkUserAnyBusinessPermission: jest.Mock;
    getActiveRoleCode: jest.Mock;
  };

  function makeContext(
    request: Partial<Request> & { user?: { userId: string; email: string; roleId: string } },
    permissionKey?: string | string[],
    activeRole?: string | string[],
  ): ExecutionContext {
    const handler = () => undefined;
    if (permissionKey) {
      Reflect.defineMetadata(REQUIRED_PERMISSION_KEY, permissionKey, handler);
    }
    if (activeRole) {
      Reflect.defineMetadata(REQUIRED_ACTIVE_ROLE_KEY, activeRole, handler);
    }
    return {
      getType: () => "http",
      getHandler: () => handler,
      getClass: () => class ChannelManagerController {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  beforeEach(() => {
    process.env.AUTHZ_ENFORCEMENT_ENABLED = "true";
    jest.spyOn(publicMatcher, "isPublic").mockReturnValue(false);
    authzService = {
      checkUserBusinessPermission: jest.fn(
        async (_userId: string, roleId: string, key: string) => {
          if (roleId === "role-owner") return OWNER_PERMS.has(key);
          if (roleId === "role-frontdesk") return FRONTDESK_PERMS.has(key);
          return false;
        },
      ),
      checkUserAnyBusinessPermission: jest.fn(
        async (_userId: string, roleId: string, keys: string[]) => {
          const set = roleId === "role-owner" ? OWNER_PERMS : FRONTDESK_PERMS;
          return keys.some((k) => set.has(k));
        },
      ),
      getActiveRoleCode: jest.fn(async (_userId: string, roleId: string) => {
        if (roleId === "role-owner") return "TENANT_OWNER";
        if (roleId === "role-frontdesk") return "HOTEL_FRONTDESK";
        return null;
      }),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("allows TENANT_OWNER on owner-only channel management endpoints", async () => {
    const guard = new AuthorizationGuard(authzService as unknown as AuthorizationService);
    const ctx = makeContext(
      {
        path: "/api/v1/channel-manager/hotels/hotel-a/connections",
        method: "POST",
        user: { userId: "owner-1", email: "owner@test.local", roleId: "role-owner" },
      },
      ["hotel.channels.manage", "platform.hotels.manage"],
      "TENANT_OWNER",
    );

    const allowed = await RequestContext.run({ requestId: "req-rbac-owner-1" }, () =>
      guard.canActivate(ctx),
    );
    expect(allowed).toBe(true);
  });

  it("allows HOTEL_FRONTDESK OTA view and marks 403 manage denial as stats-only", async () => {
    const guard = new AuthorizationGuard(authzService as unknown as AuthorizationService);

    const allowCtx = makeContext(
      {
        path: "/api/v1/channel-manager/hotels/hotel-a/ota-bookings",
        method: "GET",
        user: { userId: "fd-1", email: "frontdesk@test.local", roleId: "role-frontdesk" },
      },
      ["hotel.reservations.view", "hotel.channels.view", "platform.hotels.view"],
    );
    await expect(
      RequestContext.run({ requestId: "req-rbac-fd-allow" }, () => guard.canActivate(allowCtx)),
    ).resolves.toBe(true);

    const denyCtx = makeContext(
      {
        path: "/api/v1/channel-manager/hotels/hotel-a/connections",
        method: "POST",
        // Even if browser sends arbitrary surface/route headers, server-side decision rules apply.
        headers: { "x-vietsage-surface": "pms-web" },
        user: { userId: "fd-1", email: "frontdesk@test.local", roleId: "role-frontdesk" },
      },
      ["hotel.channels.manage", "platform.hotels.manage"],
    );

    let capturedReason: string | undefined;
    await RequestContext.run({ requestId: "req-rbac-fd-deny" }, async () => {
      await expect(guard.canActivate(denyCtx)).rejects.toBeInstanceOf(ForbiddenException);
      capturedReason = RequestContext.get()?.authzDecisionReason;
    });

    expect(capturedReason).toBe("insufficient_business_permission");
    const classified = classifyOperationalOutcome({
      httpStatus: 403,
      errorCode: "FORBIDDEN",
      action: "ChannelManagerController.createConnection",
      impact: "MEDIUM",
      authzDecisionReason: capturedReason,
    });
    expect(classified).toEqual({
      classification: "EXPECTED_DENIAL",
      severity: "P2",
      alertable: false,
      statsOnly: true,
    });
  });

  it("flags missing permission metadata as APP_CONFIG_DEFECT", async () => {
    const guard = new AuthorizationGuard(authzService as unknown as AuthorizationService);
    const brokenRouteCtx = makeContext({
      path: "/api/v1/hotels/hotel-a/unannotated",
      method: "GET",
      user: { userId: "owner-1", email: "owner@test.local", roleId: "role-owner" },
    });

    let capturedReason: string | undefined;
    await RequestContext.run({ requestId: "req-rbac-missing-meta" }, async () => {
      await expect(guard.canActivate(brokenRouteCtx)).rejects.toBeInstanceOf(ForbiddenException);
      capturedReason = RequestContext.get()?.authzDecisionReason;
    });

    expect(capturedReason).toBe("business_permission_metadata_missing");
    const classified = classifyOperationalOutcome({
      httpStatus: 403,
      errorCode: "FORBIDDEN",
      action: "BrokenController.unannotated",
      impact: "MEDIUM",
      authzDecisionReason: capturedReason,
    });
    expect(classified).toEqual({
      classification: "APP_CONFIG_DEFECT",
      severity: "P1",
      alertable: true,
      statsOnly: false,
    });
  });
});
