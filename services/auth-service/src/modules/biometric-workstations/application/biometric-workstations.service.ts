import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from "@nestjs/common";
import { generateOpaqueToken, hashOpaqueToken } from "../../../common/security/token-hash.util";
import {
  FRONTDESK_CAMERA_INTEGRATION,
  FRONTDESK_HN2N_CCCD_SCANNER,
  type HotelFeatureKey,
} from "../../../common/config/hotel-features.registry";
import { BiometricWorkstationsRepository } from "../infrastructure/biometric-workstations.repository";
import { HotelFeatureEntitlementsService } from "../../property/property-public";

export const BIOMETRIC_CLOCK = Symbol("BIOMETRIC_CLOCK");
export const BIOMETRIC_SECRET_FACTORY = Symbol("BIOMETRIC_SECRET_FACTORY");

const WORKSTATION_ALREADY_CONNECTED =
  "Khách sạn đã có trạm máy quét. Hãy ngắt kết nối trạm hiện tại trước khi kết nối trạm mới.";

@Injectable()
export class BiometricWorkstationsService {
  constructor(
    private readonly repository: BiometricWorkstationsRepository,
    private readonly hotelFeatureEntitlementsService: HotelFeatureEntitlementsService,
    @Optional() @Inject(BIOMETRIC_CLOCK) private readonly now: () => Date = () => new Date(),
    @Optional()
    @Inject(BIOMETRIC_SECRET_FACTORY)
    private readonly createSecret: () => string = generateOpaqueToken,
  ) {}

  private async assertFeatureEnabled(hotelId: string): Promise<HotelFeatureKey[]> {
    const enabledFeatures =
      await this.hotelFeatureEntitlementsService.getEnabledFeaturesForHotel(hotelId);
    if (
      !enabledFeatures.includes(FRONTDESK_HN2N_CCCD_SCANNER) &&
      !enabledFeatures.includes(FRONTDESK_CAMERA_INTEGRATION)
    ) {
      throw new ForbiddenException(
        "Tính năng máy quét CCCD hoặc Camera chưa được kích hoạt cho khách sạn này",
      );
    }
    return enabledFeatures;
  }

  async issuePairing(
    hotelId: string,
    operatorId: string,
    options: { challenge: string; ttlSeconds?: number },
  ) {
    const challenge = typeof options?.challenge === "string" ? options.challenge.trim() : "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      throw new BadRequestException("PKCE challenge không hợp lệ");
    }

    await this.assertFeatureEnabled(hotelId);
    const ttlSeconds = options.ttlSeconds ?? 300;
    const now = this.now();
    if (await this.repository.hasBoundWorkstation(hotelId, now)) {
      throw new ConflictException(WORKSTATION_ALREADY_CONNECTED);
    }

    const code = this.createSecret();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1_000);
    await this.repository.createPairing({
      codeHash: hashOpaqueToken(code),
      hotelId,
      operatorId,
      expiresAt,
      verifierChallenge: challenge,
    });
    return { code, expiresAt: expiresAt.getTime() };
  }

  async enroll(code: string, verifier: string) {
    if (!code || code.length > 256 || !verifier || verifier.length < 43 || verifier.length > 128) {
      throw new NotFoundException("Mã kết nối không hợp lệ hoặc đã hết hạn");
    }
    const enrolledAt = this.now();
    const token = this.createSecret();
    const result = await this.repository.consumeEnrollment({
      codeHash: hashOpaqueToken(code),
      consumedAt: enrolledAt,
      workstationTokenHash: hashOpaqueToken(token),
      verifier,
    });
    if (!result) {
      throw new NotFoundException("Mã kết nối không hợp lệ hoặc đã hết hạn");
    }
    if ("conflict" in result) throw new ConflictException(WORKSTATION_ALREADY_CONNECTED);
    return { token, hotelId: result.hotelId, workstationId: result.workstationId };
  }

  async bindForAccount(input: {
    hotelId: string;
    userId: string;
    sessionId: string | null;
    replaceExisting?: boolean;
  }) {
    const enabledFeatures = await this.assertFeatureEnabled(input.hotelId);
    const boundAt = this.now();
    const token = this.createSecret();
    const result = await this.repository.bindForAccount({
      hotelId: input.hotelId,
      userId: input.userId,
      sessionId: input.sessionId,
      workstationTokenHash: hashOpaqueToken(token),
      consumedAt: boundAt,
      replaceExisting: input.replaceExisting,
    });
    if (!result) {
      throw new ForbiddenException(
        "Tính năng máy quét CCCD hoặc Camera chưa được kích hoạt cho khách sạn này",
      );
    }
    if ("conflict" in result) {
      throw new ConflictException({
        code: "WORKSTATION_ALREADY_CONNECTED",
        message: WORKSTATION_ALREADY_CONNECTED,
        boundByEmail: result.boundByEmail,
        boundByRoleName: result.boundByRoleName,
      });
    }
    return {
      token,
      hotelId: result.hotelId,
      hotelName: result.hotelName,
      workstationId: result.workstationId,
      enabledFeatures: result.enabledFeatures.length ? result.enabledFeatures : enabledFeatures,
    };
  }

  async requireActiveStationHotel(token: string) {
    const workstation = await this.repository.findActiveByToken(hashOpaqueToken(token), this.now());
    if (!workstation)
      throw new UnauthorizedException("Thông tin kết nối trạm không hợp lệ hoặc đã hết hạn");
    return workstation.hotelId;
  }

  async authenticate(token: string, ttlSeconds = 30 * 24 * 60 * 60) {
    const workstation = await this.authenticateWithContext(token, ttlSeconds);
    return { id: workstation.id, hotelId: workstation.hotelId };
  }

  async authenticateWithContext(token: string, ttlSeconds = 30 * 24 * 60 * 60) {
    const seenAt = this.now();
    const workstation = await this.repository.authenticate(
      hashOpaqueToken(token),
      seenAt,
      new Date(seenAt.getTime() + ttlSeconds * 1_000),
    );
    if (!workstation)
      throw new UnauthorizedException("Thông tin kết nối máy quét không hợp lệ hoặc đã hết hạn");
    return {
      id: workstation.id,
      hotelId: workstation.hotelId,
      enabledFeatures: workstation.enabledFeatures ?? [],
    };
  }

  async revokeCurrentWorkstation(token: string) {
    const revokedAt = this.now();
    const result = await this.repository.revokeWorkstation(hashOpaqueToken(token), revokedAt);
    if (!result) {
      throw new UnauthorizedException("Thông tin kết nối máy quét không hợp lệ hoặc đã hết hạn");
    }
    return { revoked: true, workstationId: result.id, hotelId: result.hotelId };
  }

  async getWorkstationStatus(hotelId: string, freshnessMs = 10_000) {
    await this.assertFeatureEnabled(hotelId);
    const at = this.now();
    return this.repository.getWorkstationStatus(hotelId, new Date(at.getTime() - freshnessMs), at);
  }

  disconnectHotel(hotelId: string) {
    return this.repository.revokeHotel(hotelId, this.now());
  }
}
