import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { CameraLiveAnswerErrorCode } from "../domain/schemas/camera.schema";

export type LiveSessionStatus =
  | "OFFERED"
  | "ANSWERED"
  | "FAILED"
  | "EXPIRED"
  | "CLOSED";

export type CameraLiveSession = {
  sessionId: string;
  hotelId: string;
  workstationId: string;
  cameraId: string;
  cameraCode: string;
  offerSdp: string;
  answerSdp: string | null;
  errorCode: CameraLiveAnswerErrorCode | null;
  status: LiveSessionStatus;
  createdAt: Date;
  expiresAt: Date;
  lastRenewedAt: Date;
};

const DEFAULT_LEASE_TTL_MS = 45_000;
const MAX_SESSION_LIFETIME_MS = 15 * 60_000;
const PRUNE_GRACE_PERIOD_MS = 5 * 60_000;

@Injectable()
export class CameraLiveSessionStore {
  private readonly sessionsById = new Map<string, CameraLiveSession>();
  private readonly activeByCamera = new Map<string, string>(); // `${hotelId}:${cameraCode}` -> sessionId

  private cameraKey(hotelId: string, cameraCode: string): string {
    return `${hotelId}:${cameraCode}`;
  }

  createSession(
    data: {
      hotelId: string;
      workstationId: string;
      cameraId: string;
      cameraCode: string;
      offerSdp: string;
      ttlMs?: number;
    },
    now = new Date(),
  ): CameraLiveSession {
    this.cleanupExpired(now);

    const key = this.cameraKey(data.hotelId, data.cameraCode);
    const existingSessionId = this.activeByCamera.get(key);
    if (existingSessionId) {
      const existing = this.sessionsById.get(existingSessionId);
      if (existing && existing.status !== "CLOSED" && existing.status !== "EXPIRED") {
        existing.status = "CLOSED";
      }
      this.activeByCamera.delete(key);
    }

    const sessionId = randomUUID();
    const ttlMs = data.ttlMs ?? DEFAULT_LEASE_TTL_MS;
    const expiresAt = new Date(now.getTime() + ttlMs);

    const session: CameraLiveSession = {
      sessionId,
      hotelId: data.hotelId,
      workstationId: data.workstationId,
      cameraId: data.cameraId,
      cameraCode: data.cameraCode,
      offerSdp: data.offerSdp,
      answerSdp: null,
      errorCode: null,
      status: "OFFERED",
      createdAt: now,
      expiresAt,
      lastRenewedAt: now,
    };

    this.sessionsById.set(sessionId, session);
    this.activeByCamera.set(key, sessionId);

    return session;
  }

  getSessionsForWorkstation(
    workstationId: string,
    hotelId: string,
    now = new Date(),
  ): Array<{
    sessionId: string;
    cameraCode: string;
    offerSdp: string;
    expiresAt: string;
  }> {
    const active: Array<{
      sessionId: string;
      cameraCode: string;
      offerSdp: string;
      expiresAt: string;
    }> = [];

    for (const session of this.sessionsById.values()) {
      if (
        session.workstationId === workstationId &&
        session.hotelId === hotelId
      ) {
        if (session.expiresAt.getTime() <= now.getTime()) {
          if (session.status !== "CLOSED") {
            session.status = "EXPIRED";
          }
          continue;
        }

        if (session.status === "OFFERED" || session.status === "ANSWERED") {
          active.push({
            sessionId: session.sessionId,
            cameraCode: session.cameraCode,
            offerSdp: session.offerSdp,
            expiresAt: session.expiresAt.toISOString(),
          });
        }
      }
    }

    return active;
  }

  getSession(sessionId: string, now = new Date()): CameraLiveSession | null {
    const session = this.sessionsById.get(sessionId);
    if (!session) return null;

    if (
      session.expiresAt.getTime() <= now.getTime() &&
      session.status !== "CLOSED"
    ) {
      session.status = "EXPIRED";
    }

    return session;
  }

  submitAnswer(
    sessionId: string,
    workstationId: string,
    hotelId: string,
    answer: {
      answerSdp?: string;
      errorCode?: CameraLiveAnswerErrorCode;
    },
    now = new Date(),
  ): { success: boolean; duplicate?: boolean } {
    const session = this.sessionsById.get(sessionId);
    if (!session) {
      throw new NotFoundException("Phiên xem trực tiếp không tồn tại");
    }

    if (session.hotelId !== hotelId || session.workstationId !== workstationId) {
      throw new ForbiddenException(
        "Trạm không có quyền gửi kết quả cho phiên xem này",
      );
    }

    if (session.status === "CLOSED") {
      throw new BadRequestException("Phiên xem trực tiếp đã đóng");
    }

    if (session.expiresAt.getTime() <= now.getTime() || session.status === "EXPIRED") {
      session.status = "EXPIRED";
      throw new BadRequestException("Phiên xem trực tiếp đã hết hạn");
    }

    if (
      (answer.answerSdp && session.answerSdp === answer.answerSdp) ||
      (answer.errorCode && session.errorCode === answer.errorCode)
    ) {
      return { success: true, duplicate: true };
    }
    if (session.status !== "OFFERED") {
      throw new BadRequestException("Phiên xem trực tiếp đã nhận kết quả");
    }

    if (answer.answerSdp) {
      session.answerSdp = answer.answerSdp;
      session.errorCode = null;
      session.status = "ANSWERED";
    } else if (answer.errorCode) {
      session.errorCode = answer.errorCode;
      session.answerSdp = null;
      session.status = "FAILED";
    }

    return { success: true };
  }

  renewSession(
    sessionId: string,
    hotelId: string,
    extendMs = DEFAULT_LEASE_TTL_MS,
    now = new Date(),
  ): CameraLiveSession {
    const session = this.sessionsById.get(sessionId);
    if (!session || session.hotelId !== hotelId) {
      throw new NotFoundException("Phiên xem trực tiếp không tồn tại");
    }

    if (session.status === "CLOSED") {
      throw new BadRequestException("Phiên xem trực tiếp đã đóng");
    }

    if (session.expiresAt.getTime() <= now.getTime() || session.status === "EXPIRED") {
      session.status = "EXPIRED";
      throw new BadRequestException("Phiên xem trực tiếp đã hết hạn");
    }

    const maxExpiry = new Date(session.createdAt.getTime() + MAX_SESSION_LIFETIME_MS);
    const targetExpiry = new Date(now.getTime() + extendMs);
    session.expiresAt = new Date(Math.min(targetExpiry.getTime(), maxExpiry.getTime()));
    session.lastRenewedAt = now;

    return session;
  }

  closeSession(sessionId: string, hotelId: string): boolean {
    const session = this.sessionsById.get(sessionId);
    if (!session || session.hotelId !== hotelId) {
      return false;
    }

    session.status = "CLOSED";
    const key = this.cameraKey(session.hotelId, session.cameraCode);
    if (this.activeByCamera.get(key) === sessionId) {
      this.activeByCamera.delete(key);
    }
    return true;
  }

  cleanupExpired(now = new Date()): number {
    let pruned = 0;
    const cutoff = now.getTime() - PRUNE_GRACE_PERIOD_MS;

    for (const [id, session] of this.sessionsById.entries()) {
      if (session.expiresAt.getTime() < cutoff) {
        this.sessionsById.delete(id);
        const key = this.cameraKey(session.hotelId, session.cameraCode);
        if (this.activeByCamera.get(key) === id) {
          this.activeByCamera.delete(key);
        }
        pruned++;
      }
    }

    return pruned;
  }

  clear(): void {
    this.sessionsById.clear();
    this.activeByCamera.clear();
  }
}
