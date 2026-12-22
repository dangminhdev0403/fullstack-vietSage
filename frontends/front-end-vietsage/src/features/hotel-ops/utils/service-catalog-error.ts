import { extractErrorMessage, isTechnicalErrorText } from "@/libs/swal";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nestedDetail(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.detail === "string" && value.detail.trim() && !isTechnicalErrorText(value.detail)) {
    return value.detail.trim();
  }
  return nestedDetail(value.data) ?? nestedDetail(value.error);
}

export function getServiceCatalogErrorMessage(error: unknown): string {
  const fallback = "Vui lòng kiểm tra dữ liệu trong hai tab đầu của Google Sheets rồi thử lại.";

  if (
    error instanceof Error &&
    error.message &&
    error.message !== "BAD_REQUEST"
  ) {
    if (
      /network|failed to fetch|fetch failed|connection/i.test(error.message)
    ) {
      return "Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng rồi thử lại.";
    }
    return extractErrorMessage(error, fallback);
  }

  if (isRecord(error)) {
    const status = typeof error.status === "number" ? error.status : undefined;
    const detail = nestedDetail(error.data);
    if (detail) return detail;

    if (isRecord(error.data)) {
      if (typeof error.data.message === "string" && error.data.message.trim() && !isTechnicalErrorText(error.data.message)) {
        return error.data.message.trim();
      }
      if (Array.isArray(error.data.message) && error.data.message.length > 0) {
        const clean = error.data.message.filter((item): item is string => typeof item === "string" && !isTechnicalErrorText(item));
        if (clean.length > 0) return clean.join(", ");
      }
    }

    if (status === 404) return "Không tìm thấy bảng tính Google Sheets hoặc tài nguyên.";
    if (status === 403) return "Google Sheets từ chối truy cập. Vui lòng cấp quyền xem cho liên kết.";
    if (status) return extractErrorMessage(error, "Yêu cầu đồng bộ thất bại. Vui lòng thử lại.");
  }

  return fallback;
}

type SyncNoticeInput = {
  inserted: number;
  updated: number;
  disabled: number;
  unchanged: number;
  skippedRows?: number;
  skipped?: number;
  warnings: string[];
};

export function getServiceCatalogSyncNotice(result: SyncNoticeInput) {
  const skippedRows = result.skippedRows ?? result.skipped ?? 0;
  if (skippedRows > 0) {
    return {
      icon: "warning" as const,
      title: "Đồng bộ một phần",
      text: `Đã thêm ${result.inserted}, cập nhật ${result.updated}, vô hiệu hóa ${result.disabled}, giữ nguyên ${result.unchanged}, bỏ qua ${skippedRows} dòng lỗi. ${result.warnings.join(" ")}`,
    };
  }
  return {
    icon: "success" as const,
    title: "Đồng bộ Google Sheets thành công.",
    text: `Đã thêm ${result.inserted}, cập nhật ${result.updated}, vô hiệu hóa ${result.disabled}, giữ nguyên ${result.unchanged}.`,
  };
}
