CREATE TABLE "OpsNginxIngressReceipt" (
    "id" VARCHAR(32) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsNginxIngressReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OpsNginxIngressReceipt_expiresAt_idx" ON "OpsNginxIngressReceipt"("expiresAt");
