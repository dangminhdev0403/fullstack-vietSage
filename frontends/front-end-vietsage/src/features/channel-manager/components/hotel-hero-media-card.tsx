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

  const triggerMultiFilePicker = () => {
    if (!canManage || isBusy) return;
    setActiveSlot(null);
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(event.target.files ?? []);
    event.target.value = "";
    const targetSlot = activeSlot;
    setActiveSlot(null);
    if (fileList.length === 0) return;

    const isSingleSlotReplace =
      targetSlot !== null &&
      targetSlot >= 0 &&
      targetSlot < photos.length &&
      fileList.length === 1;

    const remainingSlots = Math.max(0, MAX_HERO_PHOTOS - photos.length);
    const maxPick = isSingleSlotReplace
      ? 1
      : remainingSlots > 0
        ? remainingSlots
        : MAX_HERO_PHOTOS;
    const candidates = fileList.slice(0, maxPick);
    if (fileList.length > candidates.length) {
      toast.info(`Chỉ chọn tối đa ${candidates.length} ảnh cho các vị trí còn trống.`);
    }

    const validFiles: File[] = [];
    for (const file of candidates) {
      if (!ACCEPTED_TYPES.has(file.type)) {
        await showErrorAlert("Định dạng không hợp lệ", `Tệp "${file.name}" không phải JPG, PNG hoặc WEBP.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        await showErrorAlert("Dung lượng quá lớn", `Ảnh "${file.name}" vượt quá 15MB.`);
        continue;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) return;

    try {
      const uploadedItems = await Promise.all(
        validFiles.map((file) => uploadMedia({ scope: "hotel", file })),
      );
      const uploadedUrls = uploadedItems.map((item) => item.url);
      const next = [...photos];

      if (isSingleSlotReplace && targetSlot !== null) {
        const replaced = next[targetSlot];
        next[targetSlot] = uploadedUrls[0];
        const nextPrimary = primaryUrl === replaced ? uploadedUrls[0] : primaryUrl;
        await persistPhotos(next, nextPrimary);
      } else {
        for (const url of uploadedUrls) {
          if (next.length >= MAX_HERO_PHOTOS) {
            next[MAX_HERO_PHOTOS - 1] = url;
          } else {
            next.push(url);
          }
        }
        await persistPhotos(next, primaryUrl ?? uploadedUrls[0]);
      }
      toast.success(
        uploadedUrls.length > 1
          ? `Đã tải lên ${uploadedUrls.length} ảnh đại diện khách sạn.`
          : "Đã cập nhật ảnh đại diện khách sạn.",
      );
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

        <div className="flex flex-wrap items-center gap-2">
          {canManage && photos.length < MAX_HERO_PHOTOS && (
            <button
              type="button"
              disabled={isBusy}
              onClick={triggerMultiFilePicker}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#c9a96e] bg-[#fdf6e8] px-3 py-1 text-xs font-bold text-[#6e521b] hover:bg-[#f7ebd1] transition disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="upload" className="text-sm" />
              <span>{isUploading ? "Đang tải..." : "Tải lên tối đa 3 ảnh"}</span>
            </button>
          )}
          <span className="inline-flex items-center rounded-full border border-[#dfd5c4] bg-white px-3 py-1 text-xs font-bold text-[#3d4942] whitespace-nowrap">
            {photos.length} / {MAX_HERO_PHOTOS} ảnh đã tải
          </span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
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
