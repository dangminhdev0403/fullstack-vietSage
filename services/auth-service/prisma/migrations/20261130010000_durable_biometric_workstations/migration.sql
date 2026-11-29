-- AlterTable BiometricWorkstation: make expiresAt nullable for durable workstations across offline periods
ALTER TABLE "BiometricWorkstation" ALTER COLUMN "expiresAt" DROP NOT NULL;

-- AlterTable BiometricWorkstationPairing: add verifierChallenge for PKCE S256 binding
ALTER TABLE "BiometricWorkstationPairing" ADD COLUMN IF NOT EXISTS "verifierChallenge" VARCHAR(64);
