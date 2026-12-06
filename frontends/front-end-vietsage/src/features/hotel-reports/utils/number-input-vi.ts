export function formatNumberInputVi(raw: string): string {
  const cleaned = raw.replace(/\./g, "").replace(/[^\d,]/g, "");
  if (!cleaned) return "";
  const commaIdx = cleaned.indexOf(",");
  const intRaw = commaIdx >= 0 ? cleaned.slice(0, commaIdx) : cleaned;
  const decRaw =
    commaIdx >= 0 ? cleaned.slice(commaIdx + 1).replace(/,/g, "") : null;
  const intNormalized =
    intRaw.replace(/^0+(?=\d)/, "") || (intRaw ? "0" : "");
  const intFormatted = intNormalized.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return decRaw !== null ? `${intFormatted},${decRaw}` : intFormatted;
}

export function parseNumberInputVi(formatted: string): string {
  if (!formatted) return "";
  return formatted.replace(/\./g, "").replace(",", ".");
}

export function formatJsNumberForEdit(jsNumericValue: string): string {
  if (!jsNumericValue) return "";
  return formatNumberInputVi(jsNumericValue.replace(".", ","));
}
