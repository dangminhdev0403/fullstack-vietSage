import { z } from "zod";

export const pairBiometricWorkstationSchema = z
  .object({
    code: z.string().trim().min(1, "Pairing code is required"),
  })
  .strict();

export type PairBiometricWorkstationInput = z.infer<typeof pairBiometricWorkstationSchema>;

export const enrollBiometricWorkstationSchema = z
  .object({
    code: z.string().trim().min(1, "Pairing code is required").max(256),
    verifier: z
      .string()
      .trim()
      .min(43, "Verifier must be at least 43 characters")
      .max(128, "Verifier cannot exceed 128 characters")
      .regex(/^[A-Za-z0-9._~-]+$/),
  })
  .strict();

export type EnrollBiometricWorkstationInput = z.infer<typeof enrollBiometricWorkstationSchema>;

export const issueBiometricPairingSchema = z
  .object({
    challenge: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  })
  .strict();

export type IssueBiometricPairingInput = z.infer<typeof issueBiometricPairingSchema>;
