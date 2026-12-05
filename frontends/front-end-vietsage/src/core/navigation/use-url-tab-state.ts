"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";

export type UrlTabStateOptions<T extends string> = {
  /** Query param giữ tab đang mở (mặc định `tab`). Dùng tên riêng khi một trang có nhiều cấp tab. */
  param?: string;
  /** Danh sách giá trị hợp lệ; giá trị lạ trên URL sẽ rơi về `defaultValue`. */
  values: readonly T[];
  /** Tab mặc định khi vào trang từ menu (URL không có param). */
  defaultValue: T;
  /** Chuẩn hóa giá trị đọc từ URL trước khi so khớp (ví dụ `toUpperCase`). */
  normalize?: (raw: string) => string;
};

function resolveTab<T extends string>(
  raw: string | null,
  values: readonly T[],
  defaultValue: T,
  normalize?: (raw: string) => string,
): T {
  if (!raw) return defaultValue;
  const candidate = normalize ? normalize(raw) : raw;
  return (values as readonly string[]).includes(candidate) ? (candidate as T) : defaultValue;
}

/**
 * Giữ tab con của trang trong URL để reload không tự quay về tab đầu.
 * Vào trang từ menu (URL không có param) luôn mở `defaultValue`.
 * Ghi URL bằng `history.replaceState` (Next.js đồng bộ `useSearchParams`) nên không
 * render lại server component và không thêm mục lịch sử mới.
 */
export function useUrlTabState<T extends string>({
  param = "tab",
  values,
  defaultValue,
  normalize,
}: UrlTabStateOptions<T>): [T, (next: T) => void] {
  const searchParams = useSearchParams();
  const urlTab = resolveTab(searchParams?.get(param) ?? null, values, defaultValue, normalize);

  const [activeTab, setActiveTab] = useState<T>(urlTab);
  const [syncedUrlTab, setSyncedUrlTab] = useState<T>(urlTab);
  if (syncedUrlTab !== urlTab) {
    setSyncedUrlTab(urlTab);
    setActiveTab(urlTab);
  }

  const selectTab = useCallback(
    (next: T) => {
      setActiveTab(next);
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (url.searchParams.get(param) === next) return;
      url.searchParams.set(param, next);
      // Truyền `null` để Next.js tự giữ state nội bộ và đồng bộ `useSearchParams`.
      window.history.replaceState(null, "", url.toString());
    },
    [param],
  );

  return [activeTab, selectTab];
}
