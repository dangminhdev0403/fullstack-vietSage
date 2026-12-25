const OTA_CODE_PREFIXES: Array<[RegExp, string]> = [
  [/booking\.?com|^bdc$/i, "BO"],
  [/agoda|^ago$/i, "AG"],
  [/airbnb|^abb$/i, "AB"],
  [/expedia|^exp$/i, "EX"],
  [/traveloka|^trk$/i, "TV"],
  [/trip\.?com|ctrip/i, "TP"],
  [/vrbo|^vrb$/i, "VR"],
  [/hostelworld/i, "HW"],
  [/klook/i, "KL"],
  [/hotelbeds/i, "HB"],
  [/google\s*hotel/i, "GG"],
  [/tiket/i, "TK"],
  [/mytour/i, "MT"],
  [/ivivu/i, "IV"],
];

export function resolveOtaCodePrefix(channelOrOtaName?: string | null): string {
  const raw = channelOrOtaName?.trim();
  if (!raw) return "OTA";
  for (const [pattern, prefix] of OTA_CODE_PREFIXES) {
    if (pattern.test(raw)) return prefix;
  }
  return "OTA";
}

export function formatReservationCodeWithOtaPrefix(
  baseCode: string,
  options?: { isOta?: boolean; channelName?: string | null },
): string {
  if (!options?.isOta) return baseCode;
  const prefix = resolveOtaCodePrefix(options.channelName);
  return `${prefix}-${baseCode}`;
}
