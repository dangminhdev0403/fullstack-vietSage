import { createHash, timingSafeEqual } from "node:crypto";

export function computeS256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier.trim()).digest("base64url");
}

export function verifyVerifierChallenge(
  verifier: string,
  expectedChallenge: string | null | undefined,
): boolean {
  if (!verifier || !expectedChallenge) return false;
  const computed = computeS256Challenge(verifier);
  const normalizedExpected = expectedChallenge.trim().replace(/=+$/, "");
  const normalizedComputed = computed.replace(/=+$/, "");

  // Hash both to fixed 32 bytes to ensure safe constant-time comparison
  const hashComputed = createHash("sha256").update(normalizedComputed).digest();
  const hashExpected = createHash("sha256").update(normalizedExpected).digest();
  return timingSafeEqual(hashComputed, hashExpected);
}
