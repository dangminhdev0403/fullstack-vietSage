import { z } from "zod";

export const scannerAuthorizeQuerySchema = z.object({
  port: z.coerce.number().int().min(1024).max(65535),
  state: z.string().regex(/^[A-Za-z0-9_-]{8,255}$/),
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export type ScannerAuthorizeQueryInput = z.infer<typeof scannerAuthorizeQuerySchema>;

export const scannerAuthorizeActionSchema = z.object({
  port: z.coerce.number().int().min(1024).max(65535),
  state: z.string().regex(/^[A-Za-z0-9_-]{8,255}$/),
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  trustedConsent: z.boolean().default(false),
});

export type ScannerAuthorizeActionInput = z.infer<typeof scannerAuthorizeActionSchema>;

export const scannerExchangeBodySchema = z.object({
  code: z.string().min(16).max(255),
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});

export type ScannerExchangeBodyInput = z.infer<typeof scannerExchangeBodySchema>;

export const scannerRefreshBodySchema = z.object({
  refreshToken: z.string().min(16).max(512),
  idempotencyKey: z.string().max(64).optional(),
});

export type ScannerRefreshBodyInput = z.infer<typeof scannerRefreshBodySchema>;

export const scannerRestoreBodySchema = z.object({
  ticket: z.string().min(16).max(255),
  consentProof: z.string().min(1, "Bằng chứng ủy quyền không được để trống").max(512),
});

export type ScannerRestoreBodyInput = z.infer<typeof scannerRestoreBodySchema>;

export const scannerRestorePreviewBodySchema = z.object({
  ticket: z.string().min(16).max(255),
  consentProof: z.string().min(1).max(512).optional(),
});

export type ScannerRestorePreviewBodyInput = z.infer<typeof scannerRestorePreviewBodySchema>;

export const scannerRestoreConsentBodySchema = z.object({
  ticket: z.string().min(16).max(255),
});

export type ScannerRestoreConsentBodyInput = z.infer<typeof scannerRestoreConsentBodySchema>;

export const scannerLoginBodySchema = z.object({
  email: z.string().trim().email("Email không hợp lệ").max(320),
  password: z.string().min(1, "Vui lòng nhập mật khẩu").max(256),
  trustedConsent: z.boolean().optional(),
});

export type ScannerLoginBodyInput = z.infer<typeof scannerLoginBodySchema>;

export const scannerBindWorkstationBodySchema = z.object({
  hotelId: z.string().trim().min(1, "Thiếu mã khách sạn").max(128),
});

export type ScannerBindWorkstationBodyInput = z.infer<typeof scannerBindWorkstationBodySchema>;
