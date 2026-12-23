export function sepayEnvironment() {
  const env = process.env.SEPAY_ENV?.trim() || "sandbox";
  if (process.env.NODE_ENV === "production")
    return env === "production" ? ("production" as const) : null;
  return env === "sandbox" ? ("sandbox" as const) : null;
}

export function sepayReady(
  policy: {
    bankCode: string;
    accountNumber: string;
    accountName: string;
    updatedBy?: string;
  } | null,
) {
  // The old local demo row must never be used as a SePay beneficiary. It is
  // removed by migration, and this guard keeps stale local databases safe
  // until that migration can run.
  return Boolean(
    sepayEnvironment() &&
    policy?.updatedBy !== "local-demo" &&
    policy?.accountNumber &&
    policy.bankCode &&
    policy.accountName &&
    (process.env.SEPAY_WEBHOOK_SECRET?.trim() || process.env.SEPAY_API_TOKEN?.trim()),
  );
}
