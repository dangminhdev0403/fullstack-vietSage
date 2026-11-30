-- AlterTable: link BiometricWorkstation to desktop AuthSession & operator User for unified lifecycle and audit
ALTER TABLE "BiometricWorkstation" ADD COLUMN IF NOT EXISTS "authSessionId" VARCHAR(64);
ALTER TABLE "BiometricWorkstation" ADD COLUMN IF NOT EXISTS "linkedByUserId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BiometricWorkstation_authSessionId_idx" ON "BiometricWorkstation"("authSessionId");
CREATE INDEX IF NOT EXISTS "BiometricWorkstation_linkedByUserId_idx" ON "BiometricWorkstation"("linkedByUserId");

-- AddForeignKey
ALTER TABLE "BiometricWorkstation"
  ADD CONSTRAINT "BiometricWorkstation_authSessionId_fkey"
  FOREIGN KEY ("authSessionId") REFERENCES "AuthSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BiometricWorkstation"
  ADD CONSTRAINT "BiometricWorkstation_linkedByUserId_fkey"
  FOREIGN KEY ("linkedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
