import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthSessionRevokeReason, AuthSessionStatus, UserStatus } from "@prisma/client";
import { JwtService } from "@nestjs/jwt";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { loadAppConfig } from "../../../common/config/env.config";
import {
  FRONTDESK_CAMERA_INTEGRATION,
  FRONTDESK_HN2N_CCCD_SCANNER,
  type HotelFeatureKey,
} from "../../../common/config/hotel-features.registry";
import { AppLogger } from "../../../common/logging/app-logger.service";
import type { AuthenticatedUser } from "../domain/authenticated-user";
import { AuthService } from "./authentication.service";
import { ScannerAuthRepository } from "../infrastructure/repositories/scanner-auth.repository";
import type {
  ScannerAuthorizeActionInput,
  ScannerExchangeBodyInput,
  ScannerLoginBodyInput,
  ScannerRefreshBodyInput,
} from "../domain/schemas/scanner-auth.schema";

const ACCESS_TOKEN_TYPE = "access";
const TICKET_TTL_SECONDS = 60;
const WORKSTATION_ONLINE_FRESHNESS_MS = 10_000;
const STATION_PERMISSIONS = ["hotel.stays.manage", "hotel.stays.check-in"] as const;

export interface ScannerContextHotel {
  id: string;
  code: string;
  name: string;
  enabledFeatures: HotelFeatureKey[];
  canUseScanner: boolean;
  canUseCamera: boolean;
  bound: boolean;
  online: boolean;
  boundByCurrentSession: boolean;
  boundByEmail: string | null;
  boundByRoleName: string | null;
}

export interface ScannerAccountContextResponse {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  trustedWebHandoff: boolean;
  hotels: ScannerContextHotel[];
}

export interface ScannerTokenResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  email: string;
  userId?: string;
  sessionId?: string;
}

export interface ScannerLoginResponse extends ScannerTokenResponse {
  userId: string;
  sessionId: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  trustedWebHandoff: boolean;
  hotels: ScannerContextHotel[];
}

export interface ScannerWebTicketResponse {
  url: string;
}

export interface ScannerRestoreResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  email: string;
  userId: string;
  roleId: string;
}

export interface ScannerRestorePreviewResponse {
  email: string;
  hasValidConsentProof: boolean;
  sameAccount: boolean;
  differentAccount: boolean;
  directAppLogin: boolean;
}

export interface ScannerRestoreConsentResponse {
  consentProof: string;
  email: string;
}

@Injectable()
export class ScannerAuthService {
  private readonly config = loadAppConfig();

  constructor(
    private readonly scannerRepo: ScannerAuthRepository,
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
    private readonly logger: AppLogger = new AppLogger(),
  ) {}

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private createOpaqueRefreshToken(): string {
    return `vsr_${randomBytes(48).toString("base64url")}`;
  }

  private parseTtlToMs(ttl: string): number {
    const match = /^(\d+)([smhd])$/.exec(ttl.trim());
    if (!match) return 900_000;
    const value = parseInt(match[1], 10);
    const unit = match[2];
    switch (unit) {
      case "s":
        return value * 1000;
      case "m":
        return value * 60 * 1000;
      case "h":
        return value * 60 * 60 * 1000;
      case "d":
        return value * 24 * 60 * 60 * 1000;
      default:
        return 900_000;
    }
  }

  private resolveTrustedWebOrigin(): string {
    const configured = process.env.NEXTAUTH_URL || process.env.AUTH_URL || process.env.PORTLESS_URL;
    if (configured) {
      const url = new URL(configured);
      if (
        url.protocol === "https:" ||
        (process.env.NODE_ENV !== "production" && url.protocol === "http:")
      ) {
        return url.origin;
      }
    }
    return "https://vietsage.com";
  }

  createConsentProof(sessionId: string, userId: string): string {
    const expiresAt = Date.now() + 30 * 24 * 3600 * 1000;
    const payload = `${sessionId}:${userId}:${expiresAt}`;
    const signature = createHmac("sha256", this.config.auth.jwtAccessSecret)
      .update(payload)
      .digest("base64url");
    return `${Buffer.from(payload).toString("base64url")}.${signature}`;
  }

  verifyConsentProof(proof: string, expectedSessionId: string, expectedUserId: string): boolean {
    try {
      const [encodedPayload, signature, extra] = proof.split(".");
      if (!encodedPayload || !signature || extra !== undefined) return false;

      const payload = Buffer.from(encodedPayload, "base64url").toString("utf8");
      const expectedSignature = createHmac("sha256", this.config.auth.jwtAccessSecret)
        .update(payload)
        .digest();

      const actualSignature = Buffer.from(signature, "base64url");
      if (
        actualSignature.length !== expectedSignature.length ||
        !timingSafeEqual(actualSignature, expectedSignature)
      )
        return false;

      const [sessionId, userId, expiresAtStr, extraField] = payload.split(":");
      const expiresAt = Number(expiresAtStr);
      return (
        extraField === undefined &&
        Number.isSafeInteger(expiresAt) &&
        Date.now() < expiresAt &&
        sessionId === expectedSessionId &&
        userId === expectedUserId
      );
    } catch {
      return false;
    }
  }

  private formatSourceSessionWithTrust(
    sourceSessionId: string | null | undefined,
    trusted: boolean,
  ): string {
    const cleanId = sourceSessionId ? sourceSessionId.trim() : "none";
    return `${cleanId}:trust:${trusted ? 1 : 0}`;
  }

  private parseSourceSessionWithTrust(val: string | null | undefined): {
    sourceSessionId: string | null;
    trusted: boolean;
  } {
    if (!val) return { sourceSessionId: null, trusted: false };
    if (val.includes(":trust:1")) {
      const id = val.split(":trust:")[0];
      return { sourceSessionId: id === "none" ? null : id, trusted: true };
    }
    if (val.includes(":trust:0")) {
      const id = val.split(":trust:")[0];
      return { sourceSessionId: id === "none" ? null : id, trusted: false };
    }
    return { sourceSessionId: val, trusted: false };
  }

  /**
   * Browser authorizer: user consents to link Windows Scanner.
   * Generates single-use authorization code with S256 PKCE challenge and consent proof.
   */
  async authorize(
    user: AuthenticatedUser,
    input: ScannerAuthorizeActionInput,
  ): Promise<{ code: string; redirectUrl: string; consentProof: string }> {
    if (!user.sessionId) {
      throw new UnauthorizedException("Phiên duyệt web không hợp lệ");
    }
    const rawCode = randomBytes(32).toString("base64url");
    const ticketHash = this.hashToken(rawCode);
    const expiresAt = new Date(Date.now() + TICKET_TTL_SECONDS * 1000);
    const sourceSessionFormatted = this.formatSourceSessionWithTrust(
      user.sessionId,
      input.trustedConsent,
    );

    await this.scannerRepo.createScannerAuthTicket({
      id: randomUUID(),
      ticketHash,
      purpose: "DESKTOP_EXCHANGE",
      challenge: input.challenge,
      sourceSessionId: sourceSessionFormatted,
      userId: user.userId,
      roleId: user.roleId,
      expiresAt,
    });

    const consentProof = input.trustedConsent
      ? this.createConsentProof(user.sessionId, user.userId)
      : "";
    const redirectUrl = `http://127.0.0.1:${input.port}/vietsage-scanner/account?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(input.state)}`;

    // Do not log code or raw challenge
    this.logger.info("Scanner authorization granted", {
      module: "scanner-auth",
      userId: user.userId,
      trustedConsent: input.trustedConsent,
    });

    return { code: rawCode, redirectUrl, consentProof };
  }

  /**
   * Windows Scanner exchange: POST /api/auth/scanner/account/exchange
   * Verifies PKCE S256 challenge, single use (replay protection), provisions desktop session.
   */
  async exchange(input: ScannerExchangeBodyInput): Promise<ScannerTokenResponse> {
    const ticketHash = this.hashToken(input.code);
    const ticket = await this.scannerRepo.findScannerAuthTicketByHash(
      ticketHash,
      "DESKTOP_EXCHANGE",
    );

    if (!ticket) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_INVALID",
        message: "Mã xác thực scanner không tồn tại hoặc đã hết hạn",
      });
    }

    if (ticket.consumedAt !== null) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_ALREADY_USED",
        message: "Mã xác thực scanner đã được sử dụng (chống tấn công phát lại)",
      });
    }

    const now = new Date();
    if (ticket.expiresAt.getTime() <= now.getTime()) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_EXPIRED",
        message: "Mã xác thực scanner đã hết thời gian sử dụng",
      });
    }

    // PKCE S256 check: base64url(SHA256(verifier)) === ticket.challenge
    const computedChallenge = createHash("sha256").update(input.verifier).digest("base64url");
    if (!ticket.challenge || ticket.challenge !== computedChallenge) {
      throw new BadRequestException({
        code: "AUTH_PKCE_VERIFICATION_FAILED",
        message: "Khóa xác minh PKCE S256 không hợp lệ",
      });
    }

    const user = ticket.user;
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException({
        code: "AUTH_USER_INACTIVE",
        message: "Tài khoản không hoạt động hoặc đã bị vô hiệu hóa",
      });
    }

    const { sourceSessionId, trusted } = this.parseSourceSessionWithTrust(ticket.sourceSessionId);

    if (!sourceSessionId) {
      throw new UnauthorizedException("Phiên duyệt web không hợp lệ");
    }

    // Provision separate desktop AuthSession
    const desktopSessionId = randomUUID();
    const refreshFamilyId = randomUUID();
    const refreshToken = this.createOpaqueRefreshToken();
    const accessTtlMs = this.parseTtlToMs(this.config.auth.jwtAccessTtl);
    const absoluteExpiresAt = new Date(
      now.getTime() + this.parseTtlToMs(this.config.auth.scannerSessionAbsoluteTtl),
    );
    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + this.parseTtlToMs(this.config.auth.scannerSessionIdleTtl),
        absoluteExpiresAt.getTime(),
      ),
    );

    const redeemed = await this.scannerRepo.redeemScannerAuthTicket(ticket.id, {
      id: desktopSessionId,
      userId: ticket.userId,
      roleId: ticket.roleId,
      currentRefreshHash: this.hashToken(refreshToken),
      refreshFamilyId,
      idleExpiresAt,
      absoluteExpiresAt,
      scannerClient: true,
      scannerTrustedAt: trusted ? now : null,
      sourceScannerSessionId: sourceSessionId,
    });
    if (!redeemed) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_INVALID",
        message: "Mã xác thực hoặc phiên duyệt web không còn hiệu lực",
      });
    }

    const accessTokenExpiresAt = now.getTime() + accessTtlMs;
    const accessToken = await this.jwtService.signAsync(
      {
        jti: randomUUID(),
        sid: desktopSessionId,
        sub: ticket.userId,
        email: user.email,
        roleId: ticket.roleId,
        type: ACCESS_TOKEN_TYPE,
      },
      {
        secret: this.config.auth.jwtAccessSecret,
        expiresIn: this.config.auth.jwtAccessTtl,
        issuer: this.config.auth.jwtIssuer,
        audience: this.config.auth.jwtAudience,
      },
    );

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      email: user.email,
      userId: ticket.userId,
      sessionId: desktopSessionId,
    };
  }

  private assertStationRole(me: Awaited<ReturnType<AuthService["getMe"]>>): void {
    const isSuperAdmin =
      me.activeRole.code === "SUPER_ADMIN" || me.activeRole.baseRoleCode === "SUPER_ADMIN";
    const hasStationPerm =
      isSuperAdmin || STATION_PERMISSIONS.some((permission) => me.permissions.includes(permission));
    if (!hasStationPerm) {
      throw new ForbiddenException({
        code: "AUTH_SCANNER_FORBIDDEN",
        message: "Tài khoản này chưa được phân quyền sử dụng VietSage Trạm lễ tân.",
      });
    }
  }

  private async resolveStationHotels(
    me: Awaited<ReturnType<AuthService["getMe"]>>,
    now: Date,
    currentSessionId: string,
  ): Promise<ScannerContextHotel[]> {
    const hotelIds = me.accessibleHotels.map((hotel) => hotel.id);
    const bindings = await this.scannerRepo.findWorkstationBindingsByHotelIds(hotelIds, now);
    const bindingByHotel = new Map<string, (typeof bindings)[number]>();
    for (const row of bindings) {
      if (!bindingByHotel.has(row.hotelId)) {
        bindingByHotel.set(row.hotelId, row);
      }
    }
    const onlineCutoff = now.getTime() - WORKSTATION_ONLINE_FRESHNESS_MS;

    return me.accessibleHotels.map((hotel) => {
      const binding = bindingByHotel.get(hotel.id);
      const roleMatch = binding?.linkedByUser?.userRoles.find(
        (ur) => ur.role.id === binding.authSession?.roleId,
      );
      const fallbackRole = binding?.linkedByUser?.userRoles[0];
      return {
        id: hotel.id,
        code: hotel.code,
        name: hotel.name,
        enabledFeatures: hotel.enabledFeatures,
        canUseScanner: hotel.enabledFeatures.includes(FRONTDESK_HN2N_CCCD_SCANNER),
        canUseCamera: hotel.enabledFeatures.includes(FRONTDESK_CAMERA_INTEGRATION),
        bound: Boolean(binding),
        online: Boolean(binding && binding.lastSeenAt.getTime() >= onlineCutoff),
        boundByCurrentSession: Boolean(binding && binding.authSessionId === currentSessionId),
        boundByEmail: binding?.linkedByUser?.email ?? null,
        boundByRoleName: roleMatch?.role.name ?? fallbackRole?.role.name ?? null,
      };
    });
  }

  /**
   * Direct in-app login for shared reception workstations (decoupled from Chrome session).
   * Available equally to TENANT_OWNER, HOTEL_MANAGER, and HOTEL_FRONTDESK.
   */
  async loginWithPassword(input: ScannerLoginBodyInput): Promise<ScannerLoginResponse> {
    const validated = await this.authService.validateUser(input.email, input.password);
    const me = await this.authService.getMe(validated.userId, validated.roleId);
    this.assertStationRole(me);

    const now = new Date();
    const desktopSessionId = randomUUID();
    const refreshFamilyId = randomUUID();
    const refreshToken = this.createOpaqueRefreshToken();
    const accessTtlMs = this.parseTtlToMs(this.config.auth.jwtAccessTtl);
    const absoluteExpiresAt = new Date(
      now.getTime() + this.parseTtlToMs(this.config.auth.scannerSessionAbsoluteTtl),
    );
    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + this.parseTtlToMs(this.config.auth.scannerSessionIdleTtl),
        absoluteExpiresAt.getTime(),
      ),
    );

    const trustedConsent = input.trustedConsent === true;

    await this.scannerRepo.createScannerAuthSession({
      id: desktopSessionId,
      userId: validated.userId,
      roleId: validated.roleId,
      currentRefreshHash: this.hashToken(refreshToken),
      refreshFamilyId,
      idleExpiresAt,
      absoluteExpiresAt,
      scannerClient: true,
      scannerTrustedAt: trustedConsent ? now : null,
      sourceScannerSessionId: null,
    });

    const accessTokenExpiresAt = now.getTime() + accessTtlMs;
    const accessToken = await this.jwtService.signAsync(
      {
        jti: randomUUID(),
        sid: desktopSessionId,
        sub: validated.userId,
        email: me.email,
        roleId: validated.roleId,
        type: ACCESS_TOKEN_TYPE,
      },
      {
        secret: this.config.auth.jwtAccessSecret,
        expiresIn: this.config.auth.jwtAccessTtl,
        issuer: this.config.auth.jwtIssuer,
        audience: this.config.auth.jwtAudience,
      },
    );

    const hotels = await this.resolveStationHotels(me, now, desktopSessionId);

    this.logger.info("Scanner direct app login succeeded", {
      module: "scanner-auth",
      userId: validated.userId,
      roleCode: me.activeRole.code,
      hotelCount: hotels.length,
      trustedConsent,
    });

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      email: me.email,
      userId: validated.userId,
      sessionId: desktopSessionId,
      fullName: me.fullName,
      roleCode: me.activeRole.code,
      roleName: me.activeRole.name,
      trustedWebHandoff: trustedConsent,
      hotels,
    };
  }

  /**
   * Returns current scanner account role, hotels, and live Super Admin feature entitlements.
   */
  async getContext(user: AuthenticatedUser): Promise<ScannerAccountContextResponse> {
    if (!user.sessionId) {
      throw new UnauthorizedException({
        code: "AUTH_SESSION_INVALID",
        message: "Phiên làm việc desktop scanner không hợp lệ",
      });
    }
    const [me, session] = await Promise.all([
      this.authService.getMe(user.userId, user.roleId),
      this.scannerRepo.findAuthSessionById(user.sessionId),
    ]);
    this.assertStationRole(me);

    if (!session || session.status !== AuthSessionStatus.ACTIVE || !session.scannerClient) {
      throw new UnauthorizedException({
        code: "AUTH_SESSION_INVALID",
        message: "Phiên làm việc desktop scanner không hợp lệ hoặc đã bị hủy",
      });
    }

    const now = new Date();
    const hotels = await this.resolveStationHotels(me, now, user.sessionId);

    return {
      userId: me.id,
      sessionId: user.sessionId,
      email: me.email,
      fullName: me.fullName,
      roleCode: me.activeRole.code,
      roleName: me.activeRole.name,
      trustedWebHandoff: Boolean(session.scannerTrustedAt),
      hotels,
    };
  }

  /**
   * Windows Scanner silent refresh: POST /api/auth/scanner/account/refresh
   * Routed through existing AuthenticationService.refresh for full idempotency,
   * rotation, historical token tracking, and replay detection.
   */
  async refresh(
    input: ScannerRefreshBodyInput,
    idempotencyKey?: string,
  ): Promise<ScannerTokenResponse> {
    const tokens = await this.authService.refreshScannerSession(input.refreshToken, idempotencyKey);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      email: tokens.email,
    };
  }

  /**
   * Linked sign-out: DELETE /api/auth/scanner/account
   * Explicit sign-out invalidates auto-sign-in both directions for this linked session only.
   */
  async logout(sessionId: string): Promise<{ success: true }> {
    await this.authService.logout(sessionId);

    this.logger.info("Scanner account signed out with linked revocation", {
      module: "scanner-auth",
      sessionId,
    });

    return { success: true };
  }

  /**
   * Desktop requests web restore ticket: POST /api/auth/scanner/account/web-ticket
   * Only allowed if:
   * 1. Desktop session is active and not expired.
   * 2. Desktop session was explicitly consented as trusted PC (scannerTrustedAt != null).
   * 3. Originating web session was NOT explicitly logged out/revoked (expiry alone CAN restore).
   * URL derived ONLY from trusted configured origin, NEVER raw caller Origin.
   */
  async createWebTicket(desktopSessionId: string): Promise<ScannerWebTicketResponse> {
    const session = await this.scannerRepo.findAuthSessionById(desktopSessionId);
    const now = new Date();
    if (
      !session ||
      session.status !== AuthSessionStatus.ACTIVE ||
      (session.idleExpiresAt && session.idleExpiresAt.getTime() <= now.getTime()) ||
      (session.absoluteExpiresAt && session.absoluteExpiresAt.getTime() <= now.getTime())
    ) {
      throw new UnauthorizedException({
        code: "AUTH_SESSION_INVALID",
        message: "Phiên làm việc desktop scanner không hợp lệ hoặc đã hết hạn",
      });
    }

    if (!session.scannerClient) {
      throw new ForbiddenException({
        code: "NOT_SCANNER_CLIENT",
        message: "Chỉ phiên Windows Scanner mới có thể yêu cầu khôi phục phiên web",
      });
    }

    // Verification: explicit consent for trusted PC (default off/shared)
    if (!session.scannerTrustedAt) {
      throw new ForbiddenException({
        code: "SCANNER_NOT_TRUSTED",
        message: "Thiết bị chưa được cấp quyền tin cậy để tự động khôi phục phiên web",
      });
    }

    // Verification: if originating web session was explicitly logged out or revoked, deny handoff!
    if (session.sourceScannerSessionId) {
      const originatingWebSession = await this.scannerRepo.findAuthSessionById(
        session.sourceScannerSessionId,
      );
      if (
        originatingWebSession &&
        originatingWebSession.status === AuthSessionStatus.REVOKED &&
        originatingWebSession.revokeReason === AuthSessionRevokeReason.LOGOUT
      ) {
        throw new ForbiddenException({
          code: "ORIGINATING_SESSION_EXPLICITLY_REVOKED",
          message: "Phiên đăng nhập web gốc đã đăng xuất chủ động, không thể khôi phục tự động",
        });
      }
    }

    // Generate short-lived single-use web ticket (transient fragment proof)
    const rawTicket = randomBytes(32).toString("hex");
    const ticketHash = this.hashToken(rawTicket);
    const expiresAt = new Date(Date.now() + TICKET_TTL_SECONDS * 1000);

    await this.scannerRepo.createScannerAuthTicket({
      id: randomUUID(),
      ticketHash,
      purpose: "WEB_RESTORE",
      sourceSessionId: session.id,
      userId: session.userId,
      roleId: session.roleId,
      expiresAt,
    });

    const trustedOrigin = this.resolveTrustedWebOrigin();
    const restoreUrl = `${trustedOrigin}/scanner/account/restore#ticket=${rawTicket}`;

    return { url: restoreUrl };
  }

  async resolveBearerUserId(
    authHeader?: string,
    options?: { allowExpired?: boolean },
  ): Promise<string | null> {
    const token = /^Bearer\s+([^\s]+)$/i.exec(authHeader ?? "")?.[1];
    if (!token) return null;
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub?: string;
        sid?: string;
        type?: string;
      }>(token, {
        secret: this.config.auth.jwtAccessSecret,
        issuer: this.config.auth.jwtIssuer,
        audience: this.config.auth.jwtAudience,
        ...(options?.allowExpired ? { ignoreExpiration: true } : {}),
      });
      if (payload.type !== ACCESS_TOKEN_TYPE || typeof payload.sub !== "string") {
        return null;
      }
      if (typeof payload.sid === "string" && payload.sid.length > 0) {
        const session = await this.scannerRepo.findAuthSessionById(payload.sid);
        const nowMs = Date.now();
        if (
          !session ||
          session.status !== AuthSessionStatus.ACTIVE ||
          (session.idleExpiresAt && session.idleExpiresAt.getTime() <= nowMs) ||
          (session.absoluteExpiresAt && session.absoluteExpiresAt.getTime() <= nowMs)
        ) {
          return null;
        }
      }
      return payload.sub;
    } catch {
      return null;
    }
  }

  private async validateWebRestoreTicket(ticket: string) {
    const ticketHash = this.hashToken(ticket);
    const record = await this.scannerRepo.findScannerAuthTicketByHash(ticketHash, "WEB_RESTORE");

    if (!record) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_INVALID",
        message: "Vé khôi phục phiên web không hợp lệ hoặc không tồn tại",
      });
    }

    if (record.consumedAt !== null) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_ALREADY_USED",
        message: "Vé khôi phục phiên web đã được sử dụng (chống phát lại)",
      });
    }

    const now = new Date();
    if (record.expiresAt.getTime() <= now.getTime()) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_EXPIRED",
        message: "Vé khôi phục phiên web đã hết hạn",
      });
    }

    if (!record.sourceSessionId) {
      throw new UnauthorizedException({
        code: "SOURCE_SESSION_MISSING",
        message: "Vé không chứa thông tin phiên nguồn",
      });
    }

    const desktopSession = await this.scannerRepo.findAuthSessionById(record.sourceSessionId);
    if (
      !desktopSession ||
      desktopSession.status !== AuthSessionStatus.ACTIVE ||
      (desktopSession.idleExpiresAt && desktopSession.idleExpiresAt.getTime() <= now.getTime()) ||
      (desktopSession.absoluteExpiresAt &&
        desktopSession.absoluteExpiresAt.getTime() <= now.getTime())
    ) {
      throw new UnauthorizedException({
        code: "DESKTOP_SESSION_REVOKED",
        message: "Phiên làm việc desktop scanner đã đăng xuất hoặc hết hạn",
      });
    }

    if (!desktopSession.scannerClient || !desktopSession.scannerTrustedAt) {
      throw new ForbiddenException({
        code: "SCANNER_NOT_TRUSTED",
        message: "Thiết bị desktop scanner đã bị hủy quyền tin cậy",
      });
    }

    if (desktopSession.sourceScannerSessionId) {
      const origWeb = await this.scannerRepo.findAuthSessionById(
        desktopSession.sourceScannerSessionId,
      );
      if (
        origWeb &&
        origWeb.status === AuthSessionStatus.REVOKED &&
        origWeb.revokeReason === AuthSessionRevokeReason.LOGOUT
      ) {
        throw new ForbiddenException({
          code: "ORIGINATING_SESSION_EXPLICITLY_REVOKED",
          message: "Phiên đăng nhập web ban đầu đã đăng xuất chủ động",
        });
      }
    }

    const user = record.user;
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException({
        code: "AUTH_USER_INACTIVE",
        message: "Tài khoản không hoạt động",
      });
    }

    return { record, desktopSession, user, now };
  }

  /**
   * Non-consuming inspection of a web restore ticket for the browser restore UI.
   * Never returns secrets or session identifiers.
   */
  async previewWebRestore(
    ticket: string,
    currentBrowserUserId?: string | null,
    consentProof?: string | null,
  ): Promise<ScannerRestorePreviewResponse> {
    const { record, desktopSession, user } = await this.validateWebRestoreTicket(ticket);
    const expectedConsentSessionId = desktopSession.sourceScannerSessionId ?? desktopSession.id;
    const hasValidConsentProof = Boolean(
      consentProof &&
      this.verifyConsentProof(consentProof, expectedConsentSessionId, record.userId),
    );

    return {
      email: user.email,
      hasValidConsentProof,
      sameAccount: Boolean(currentBrowserUserId && currentBrowserUserId === record.userId),
      differentAccount: Boolean(currentBrowserUserId && currentBrowserUserId !== record.userId),
      directAppLogin: desktopSession.sourceScannerSessionId === null,
    };
  }

  /**
   * Issues browser-binding consent proof after explicit same-origin user approval
   * for a direct in-app login session (where no prior browser PKCE session existed).
   */
  async grantDirectRestoreConsent(
    ticket: string,
    currentBrowserUserId?: string | null,
  ): Promise<ScannerRestoreConsentResponse> {
    const { record, desktopSession, user } = await this.validateWebRestoreTicket(ticket);

    if (desktopSession.sourceScannerSessionId !== null) {
      throw new ForbiddenException({
        code: "DIRECT_CONSENT_NOT_ALLOWED",
        message: "Phiên này yêu cầu bằng chứng ủy quyền từ trình duyệt phê duyệt ban đầu",
      });
    }

    if (currentBrowserUserId && currentBrowserUserId !== record.userId) {
      throw new ConflictException({
        code: "DIFFERENT_ACCOUNT_ALREADY_LOGGED_IN",
        message:
          "Trình duyệt đang đăng nhập tài khoản khác. Vui lòng đăng xuất tài khoản hiện tại trước khi khôi phục.",
      });
    }

    const consentProof = this.createConsentProof(desktopSession.id, record.userId);
    return {
      consentProof,
      email: user.email,
    };
  }

  /**
   * Browser consumes web restore ticket: POST /api/auth/scanner/account/restore
   * Single-use ticket consumption, account preservation (never silently replace different account).
   * Validates browser consent proof to protect against Login CSRF.
   */
  async restoreWebSession(
    ticket: string,
    currentBrowserUserId?: string | null,
    consentProof?: string | null,
  ): Promise<ScannerRestoreResponse> {
    const { record, desktopSession, user, now } = await this.validateWebRestoreTicket(ticket);

    // Browser binding check (anti-Login-CSRF):
    // Require valid proof bound to either the originating PKCE web session or the direct-login desktop session.
    if (!consentProof) {
      throw new ForbiddenException({
        code: "CONSENT_PROOF_REQUIRED",
        message: "Yêu cầu bằng chứng ủy quyền trình duyệt (consent proof)",
      });
    }

    const expectedConsentSessionId = desktopSession.sourceScannerSessionId ?? desktopSession.id;
    const isBound = this.verifyConsentProof(consentProof, expectedConsentSessionId, record.userId);
    if (!isBound) {
      throw new ForbiddenException({
        code: "CONSENT_BROWSER_MISMATCH",
        message: "Trình duyệt này không khớp với trình duyệt đã phê duyệt ủy quyền",
      });
    }

    // Same account preservation: existing different browser account never silently replaced
    if (currentBrowserUserId && currentBrowserUserId !== record.userId) {
      throw new ConflictException({
        code: "DIFFERENT_ACCOUNT_ALREADY_LOGGED_IN",
        message:
          "Trình duyệt đang đăng nhập tài khoản khác. Vui lòng đăng xuất tài khoản hiện tại trước khi khôi phục.",
      });
    }

    // Provision new web session linked to the desktop session
    const webSessionId = randomUUID();
    const refreshFamilyId = randomUUID();
    const refreshToken = this.createOpaqueRefreshToken();
    const accessTtlMs = this.parseTtlToMs(this.config.auth.jwtAccessTtl);
    const absoluteExpiresAt = new Date(
      now.getTime() + this.parseTtlToMs(this.config.auth.sessionAbsoluteTtl),
    );
    const idleExpiresAt = new Date(
      now.getTime() + this.parseTtlToMs(this.config.auth.sessionIdleTtl),
    );

    const redeemed = await this.scannerRepo.redeemScannerAuthTicket(record.id, {
      id: webSessionId,
      userId: record.userId,
      roleId: record.roleId,
      currentRefreshHash: this.hashToken(refreshToken),
      refreshFamilyId,
      idleExpiresAt,
      absoluteExpiresAt,
      scannerClient: false,
      scannerTrustedAt: null,
      sourceScannerSessionId: record.sourceSessionId,
    });
    if (!redeemed) {
      throw new UnauthorizedException({
        code: "AUTH_TICKET_INVALID",
        message: "Vé khôi phục hoặc phiên Scanner không còn hiệu lực",
      });
    }

    const accessTokenExpiresAt = now.getTime() + accessTtlMs;
    const accessToken = await this.jwtService.signAsync(
      {
        jti: randomUUID(),
        sid: webSessionId,
        sub: record.userId,
        email: user.email,
        roleId: record.roleId,
        type: ACCESS_TOKEN_TYPE,
      },
      {
        secret: this.config.auth.jwtAccessSecret,
        expiresIn: this.config.auth.jwtAccessTtl,
        issuer: this.config.auth.jwtIssuer,
        audience: this.config.auth.jwtAudience,
      },
    );

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      email: user.email,
      userId: record.userId,
      roleId: record.roleId,
    };
  }
}
