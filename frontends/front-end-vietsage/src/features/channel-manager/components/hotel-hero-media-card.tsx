"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showErrorAlert } from "@/libs/swal";
import {
  useDirectBookingConfig,
  useUpdateDirectBookingConfig,
  useUploadDirectBookingMedia,
} from "../hooks/use-channel-manager";
import { SafeMediaImage } from "./safe-media-image";

interface HotelHeroMediaCardProps {
  hotelId: string;
  roleScope?: "owner" | "admin";
  canManage?: boolean;
}

const MAX_HERO_PHOTOS = 3;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function buildHeroPhotoList(
  thumbnailUrl: string | null | undefined,
  galleryImages: string[] | null | undefined,
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const candidate of [thumbnailUrl, ...(galleryImages ?? [])]) {
    const trimmed = typeof candidate === "string" ? candidate.trim() : "";
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    ordered.push(trimmed);
    if (ordered.length >= MAX_HERO_PHOTOS) break;
  }
  return ordered;
}

export function HotelHeroMediaCard({
  hotelId,
  roleScope = "owner",
  canManage = true,
}: HotelHeroMediaCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { data: configData, isLoading } = useDirectBookingConfig({ hotelId, roleScope });
  const { updateConfig, isUpdating } = useUpdateDirectBookingConfig({ hotelId, roleScope });
  const { uploadMedia, isUploading } = useUploadDirectBookingMedia({ hotelId, roleScope });
  const [activeSlot, setActiveSlot] = useState<number | null>(null);

  const photos = useMemo(
    () =>
      buildHeroPhotoList(
        configData?.config.thumbnailUrl,
        configData?.config.galleryImages,
      ),
    [configData?.config.thumbnailUrl, configData?.config.galleryImages],
  );

  const primaryUrl = configData?.config.thumbnailUrl?.trim() || photos[0] || null;
  const isBusy = isUploading || isUpdating;

  const persistPhotos = async (nextPhotos: string[], nextPrimaryUrl?: string | null) => {
    const deduped = Array.from(new Set(nextPhotos.map((u) => u.trim()).filter(Boolean))).slice(
      0,
      MAX_HERO_PHOTOS,
    );
    const resolvedPrimary =
      nextPrimaryUrl && deduped.includes(nextPrimaryUrl)
        ? nextPrimaryUrl
        : (deduped[0] ?? null);
    const remaining = resolvedPrimary ? deduped.filter((u) => u !== resolvedPrimary) : [];

    await updateConfig({
      thumbnailUrl: resolvedPrimary,
      galleryImages: remaining,
    });
  };

  const triggerFilePicker = (slotIndex: number) => {
    if (!canManage || isBusy) return;
    setActiveSlot(slotIndex);
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const targetSlot = activeSlot;
    setActiveSlot(null);
    if (!file) return;

    if (!ACCEPTED_TYPES.has(file.type)) {
      await showErrorAlert("Định dạng không hợp lệ", "Vui lòng chọn ảnh JPG, PNG hoặc WEBP.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      await showErrorAlert("Dung lượng quá lớn", "Ảnh không được vượt quá 15MB.");
      return;
    }

    try {
      const uploaded = await uploadMedia({ scope: "hotel", file });
      const next = [...photos];
      if (targetSlot !== null && targetSlot >= 0 && targetSlot < next.length) {
        const replaced = next[targetSlot];
        next[targetSlot] = uploaded.url;
        const nextPrimary = primaryUrl === replaced ? uploaded.url : primaryUrl;
        await persistPhotos(next, nextPrimary);
      } else {
        if (next.length >= MAX_HERO_PHOTOS) {
          next[MAX_HERO_PHOTOS - 1] = uploaded.url;
        } else {
          next.push(uploaded.url);
        }
        await persistPhotos(next, primaryUrl ?? uploaded.url);
      }
      toast.success("Đã cập nhật ảnh đại diện khách sạn.");
    } catch (error) {
      await showErrorAlert(
        "Không thể tải ảnh lên",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  };

  const handleSetPrimary = async (url: string) => {
    if (!canManage || isBusy) return;
    try {
      await persistPhotos(photos, url);
      toast.success("Đã chọn làm ảnh đại diện chính.");
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật ảnh đại diện",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  };

  const handleRemovePhoto = async (url: string) => {
    if (!canManage || isBusy) return;
    try {
      const next = photos.filter((item) => item !== url);
      const nextPrimary = primaryUrl === url ? (next[0] ?? null) : primaryUrl;
      await persistPhotos(next, nextPrimary);
      toast.success("Đã xóa ảnh khỏi hồ sơ khách sạn.");
    } catch (error) {
      await showErrorAlert(
        "Không thể xóa ảnh",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  };

  return (
    <section className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-6 sm:p-7 shadow-[0_4px_20px_rgba(23,32,27,0.04)] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#eae3d5] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[#17201b] text-balance flex items-center gap-2">
            <VsIcon name="photo_library" className="text-xl text-[#8c6d29]" />
            <span>Hình ảnh đại diện khách sạn (Tối đa 3 ảnh)</span>
          </h2>
          <p className="mt-1 text-sm text-[#5a6760] text-pretty">
            Hiển thị tại trang đặt phòng trực tuyến VietSage Booking và không bị ảnh hưởng khi khởi động lại dữ liệu vận hành.
          </p>
        </div>

        <span className="inline-flex items-center rounded-full border border-[#dfd5c4] bg-white px-3 py-1 text-xs font-bold text-[#3d4942] whitespace-nowrap">
          {photos.length} / {MAX_HERO_PHOTOS} ảnh đã tải
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileSelected}
      />

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="aspect-[16/10] animate-pulse rounded-2xl border border-[#e5ddcd] bg-[#f4efe6]"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[0, 1, 2].map((slotIndex) => {
            const url = photos[slotIndex] ?? null;
            const isPrimary = Boolean(url && url === primaryUrl);

            return (
              <div
                key={slotIndex}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition ${
                  isPrimary
                    ? "border-[#8c6d29] ring-2 ring-[#8c6d29]/20 shadow-sm"
                    : "border-[#e5ddcd]"
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#f4efe6]">
                  <SafeMediaImage
                    src={url}
                    alt={`Ảnh khách sạn ${slotIndex + 1}`}
                    emptyLabel={`Chưa có ảnh ${slotIndex + 1}`}
                    iconName="add_photo_alternate"
                  />

                  {isPrimary && (
                    <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#24473d] px-2.5 py-1 text-xs font-bold text-white shadow-xs whitespace-nowrap">
                      <VsIcon name="star" className="text-sm text-[#e8b363]" />
                      <span>Ảnh đại diện</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#efe8dc] p-3">
                  {url ? (
                    <>
                      <button
                        type="button"
                        disabled={!canManage || isBusy || isPrimary}
                        onClick={() => void handleSetPrimary(url)}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${
                          isPrimary
                            ? "bg-[#f5ebe0] text-[#473318] cursor-default"
                            : "border border-[#d8cbb6] bg-white text-[#24473d] hover:bg-[#fbf8f2] cursor-pointer disabled:opacity-50"
                        }`}
                      >
                        <VsIcon name={isPrimary ? "check_circle" : "star_outline"} className="text-sm" />
                        <span>{isPrimary ? "Đang là đại diện" : "Ảnh đại diện"}</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canManage || isBusy}
                          onClick={() => triggerFilePicker(slotIndex)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <VsIcon name="upload" className="text-sm" />
                          <span>Đổi ảnh</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canManage || isBusy}
                          onClick={() => void handleRemovePhoto(url)}
                          aria-label={`Xóa ảnh ${slotIndex + 1}`}
                          className="inline-flex min-h-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                        >
                          <VsIcon name="delete" className="text-sm" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={!canManage || isBusy}
                      onClick={() => triggerFilePicker(slotIndex)}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#c7b89c] bg-[#fbf8f2] px-4 py-2 text-xs font-bold text-[#24473d] hover:bg-[#f3ece0] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <VsIcon name="cloud_upload" className="text-base" />
                      <span>{isUploading ? "Đang tải lên..." : "Tải ảnh lên"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
