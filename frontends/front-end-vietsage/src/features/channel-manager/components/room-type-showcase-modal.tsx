"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showErrorAlert, showSuccessAlert } from "@/libs/swal";
import {
  useUpdateDirectBookingRoomType,
  useUploadDirectBookingMedia,
} from "../hooks/use-channel-manager";
import type { DirectBookingRoomTypeItem } from "../types/channel-manager.types";
import { SafeMediaImage } from "./safe-media-image";
import { FormattedDescriptionEditor } from "@/components/formatted-description";

interface RoomTypeShowcaseModalProps {
  hotelId: string;
  roomType: DirectBookingRoomTypeItem | null;
  roleScope?: "owner" | "admin";
  canManage?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

const MAX_ROOM_PHOTOS = 10;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function formatPriceInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits ? new Intl.NumberFormat("vi-VN").format(Number(digits)) : "";
}

function rawPrice(value: string): string {
  return value.replace(/\D/g, "");
}

export function RoomTypeShowcaseModal({
  hotelId,
  roomType,
  roleScope = "owner",
  canManage = true,
  onClose,
  onSaved,
}: RoomTypeShowcaseModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { updateRoomType, isUpdating } = useUpdateDirectBookingRoomType({
    hotelId,
    roleScope,
  });
  const { uploadMedia, isUploading } = useUploadDirectBookingMedia({
    hotelId,
    roleScope,
  });

  const [isListedOnline, setIsListedOnline] = useState(true);
  const [name, setName] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [maxOccupancy, setMaxOccupancy] = useState("");
  const [hasSeaView, setHasSeaView] = useState(false);
  const [areaSqm, setAreaSqm] = useState("");
  const [bedType, setBedType] = useState("");
  const [bedCount, setBedCount] = useState("1");
  const [description, setDescription] = useState("");
  const [amenitiesText, setAmenitiesText] = useState("");
  const [images, setImages] = useState<string[]>([]);

  const [syncedRoomType, setSyncedRoomType] = useState<DirectBookingRoomTypeItem | null>(null);
  if (roomType !== syncedRoomType) {
    setSyncedRoomType(roomType);
    if (roomType) {
      setIsListedOnline(roomType.isListedOnline);
      setName(roomType.name);
      setBasePrice(roomType.basePrice != null ? String(roomType.basePrice) : "");
      setMaxOccupancy(roomType.maxOccupancy != null ? String(roomType.maxOccupancy) : "");
      setHasSeaView(Boolean(roomType.hasSeaView));
      setAreaSqm(roomType.areaSqm != null ? String(roomType.areaSqm) : "");
      setBedType(roomType.bedType ?? "");
      setBedCount(roomType.bedCount != null ? String(roomType.bedCount) : "1");
      setDescription(roomType.description ?? "");
      setAmenitiesText((roomType.amenities ?? []).join(", "));
      setImages(Array.isArray(roomType.images) ? roomType.images : []);
    }
  }

  if (!roomType) return null;

  const isBusy = isUpdating || isUploading;

  const handleUploadFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (fileList.length === 0 || !canManage) return;

    const remainingSlots = MAX_ROOM_PHOTOS - images.length;
    if (remainingSlots <= 0) {
      await showErrorAlert(
        "Đã đạt giới hạn ảnh",
        `Mỗi hạng phòng hỗ trợ tối đa ${MAX_ROOM_PHOTOS} hình ảnh.`,
      );
      return;
    }

    const candidates = fileList.slice(0, remainingSlots);
    const uploadedUrls: string[] = [];

    try {
      for (const file of candidates) {
        if (!ACCEPTED_TYPES.has(file.type)) {
          await showErrorAlert("Định dạng không hợp lệ", `Tệp "${file.name}" không phải JPG, PNG hoặc WEBP.`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          await showErrorAlert("Dung lượng quá lớn", `Ảnh "${file.name}" vượt quá 15MB.`);
          continue;
        }
        const uploaded = await uploadMedia({
          scope: "room-type",
          roomTypeId: roomType.id,
          file,
        });
        uploadedUrls.push(uploaded.url);
      }

      if (uploadedUrls.length > 0) {
        setImages((prev) => Array.from(new Set([...prev, ...uploadedUrls])));
        toast.success(`Đã tải lên ${uploadedUrls.length} ảnh cho hạng ${roomType.name}.`);
      }
    } catch (error) {
      await showErrorAlert(
        "Không thể tải ảnh lên",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  };

  const handleSetPrimaryRoomImage = (url: string) => {
    setImages((prev) => [url, ...prev.filter((item) => item !== url)]);
  };

  const handleRemoveRoomImage = (url: string) => {
    setImages((prev) => prev.filter((item) => item !== url));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    const amenities = amenitiesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      await updateRoomType(roomType.id, {
        name: name.trim(),
        basePrice: basePrice.trim() ? Number(basePrice) : null,
        maxOccupancy: maxOccupancy.trim() ? Number(maxOccupancy) : null,
        isListedOnline,
        description: description.trim() || null,
        areaSqm: areaSqm.trim() ? Number(areaSqm) : null,
        bedType: bedType.trim() || null,
        bedCount: bedCount.trim() ? Number(bedCount) : null,
        hasSeaView,
        amenities,
        images,
      });
      onSaved?.();
      onClose();
      await showSuccessAlert(
        "Cập nhật thành công",
        `Đã lưu thông tin hiển thị cho hạng phòng "${name.trim()}".`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể lưu thông tin hạng phòng",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-type-showcase-modal-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 md:p-6 backdrop-blur-xs overflow-y-auto"
    >
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-[#efe8dc] pb-4">
          <div>
            <h3
              id="room-type-showcase-modal-title"
              className="text-xl font-bold text-[#17201b] text-balance"
            >
              Hình ảnh &amp; thông tin hạng phòng: {roomType.name}
            </h3>
            <p className="mt-1 text-xs text-[#69726b] text-pretty">
              Cấu hình ảnh riêng cho hạng phòng này trên VietSage Booking (không dùng chung với ảnh đại diện khách sạn).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng hộp thoại"
          >
            <VsIcon name="close" className="text-lg" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          {/* Room Type Images Upload & Mapping Section */}
          <div className="rounded-2xl border border-[#e5dcd0] bg-[#fbf8f2] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#17201b] text-balance">
                  Thư viện ảnh hạng phòng ({images.length}/{MAX_ROOM_PHOTOS})
                </h4>
                <p className="text-xs text-[#69726b] text-pretty">
                  Ảnh đầu tiên là ảnh đại diện của hạng phòng. Nếu chưa chọn ảnh đại diện, hệ thống lấy ảnh đầu tiên theo thứ tự tải lên.
                </p>
              </div>
              {canManage && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleUploadFiles}
                  />
                  <button
                    type="button"
                    disabled={isBusy || images.length >= MAX_ROOM_PHOTOS}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#24473d] px-4 py-2 text-xs font-bold text-white hover:bg-[#1b362e] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <VsIcon name="cloud_upload" className="text-base" />
                    <span>{isUploading ? "Đang tải lên..." : "Tải ảnh hạng phòng"}</span>
                  </button>
                </>
              )}
            </div>

            {images.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="aspect-[16/10] overflow-hidden rounded-xl border border-dashed border-[#d8cbb6]">
                  <SafeMediaImage
                    src={null}
                    alt={roomType.name}
                    emptyLabel="Chưa có ảnh hạng phòng"
                    iconName="king_bed"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {images.map((url, idx) => {
                  const isPrimary = idx === 0;
                  return (
                    <div
                      key={url}
                      className={`overflow-hidden rounded-xl border bg-white ${
                        isPrimary ? "border-[#8c6d29] ring-2 ring-[#8c6d29]/20" : "border-[#e5dcd0]"
                      }`}
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#f4efe6]">
                        <SafeMediaImage
                          src={url}
                          alt={`${roomType.name} ${idx + 1}`}
                          emptyLabel="Đang chờ ảnh"
                        />
                        {isPrimary && (
                          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#24473d] px-2.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">
                            <VsIcon name="star" className="text-xs text-[#e8b363]" />
                            <span>Ảnh đại diện</span>
                          </span>
                        )}
                      </div>

                      {canManage && (
                        <div className="flex items-center justify-between gap-2 border-t border-[#efe8dc] p-2.5">
                          <button
                            type="button"
                            disabled={isPrimary || isBusy}
                            onClick={() => handleSetPrimaryRoomImage(url)}
                            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap ${
                              isPrimary
                                ? "bg-[#f5ebe0] text-[#473318] cursor-default"
                                : "border border-[#d8cbb6] bg-white text-[#24473d] hover:bg-[#fbf8f2] cursor-pointer"
                            }`}
                          >
                            <VsIcon name={isPrimary ? "check_circle" : "star_outline"} className="text-sm" />
                            <span>{isPrimary ? "Ảnh chính" : "Ảnh đại diện"}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRemoveRoomImage(url)}
                            aria-label={`Xóa ảnh ${idx + 1}`}
                            className="inline-flex min-h-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            <VsIcon name="delete" className="text-sm" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-xl border border-[#e5dcd0] bg-[#fbf8f2] p-4">
            <label className="inline-flex items-center gap-2 text-sm font-bold text-[#17201b] cursor-pointer">
              <input
                type="checkbox"
                checked={isListedOnline}
                disabled={!canManage}
                onChange={(e) => setIsListedOnline(e.target.checked)}
                className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
              />
              <span>Mở bán hạng phòng này trên Web Đặt Phòng</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#17201b] cursor-pointer">
              <input
                type="checkbox"
                checked={hasSeaView}
                disabled={!canManage}
                onChange={(e) => setHasSeaView(e.target.checked)}
                className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
              />
              <span>Có hướng biển / tầm nhìn đẹp</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Tên hạng phòng</span>
              <input type="text" value={name} disabled={!canManage} onChange={(e) => setName(e.target.value)} required maxLength={160} className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none" />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Giá cơ sở / đêm (₫)</span>
              <input type="text" inputMode="numeric" minLength={0} value={formatPriceInput(basePrice)} disabled={!canManage} onChange={(e) => setBasePrice(rawPrice(e.target.value))} placeholder="VD: 900.000" className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none" />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Sức chứa (khách)</span>
              <input type="number" min={1} max={20} value={maxOccupancy} disabled={!canManage} onChange={(e) => setMaxOccupancy(e.target.value)} required className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none" />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Diện tích (m²)</span>
              <input
                type="number"
                min={1}
                value={areaSqm}
                disabled={!canManage}
                onChange={(e) => setAreaSqm(e.target.value)}
                placeholder="VD: 32"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Loại giường</span>
              <input
                type="text"
                value={bedType}
                disabled={!canManage}
                onChange={(e) => setBedType(e.target.value)}
                placeholder="VD: 1 Giường King"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">Số lượng giường</span>
              <input
                type="number"
                min={1}
                max={10}
                value={bedCount}
                disabled={!canManage}
                onChange={(e) => setBedCount(e.target.value)}
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
              />
            </label>
          </div>

          <FormattedDescriptionEditor
            id="room-type-showcase-description"
            label="Mô tả hạng phòng"
            rows={4}
            value={description}
            disabled={!canManage}
            onChange={setDescription}
            placeholder={"VD:\nMỗi phòng tiêu chuẩn dành cho **02 người lớn** và **01 trẻ em dưới 06 tuổi** (miễn phí).\n- Ban công riêng hướng phố\n- Trang bị bếp nhỏ và máy giặt"}
          />

          <label className="block space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Tiện nghi nổi bật (phân cách bằng dấu phẩy)
            </span>
            <input
              type="text"
              value={amenitiesText}
              disabled={!canManage}
              onChange={(e) => setAmenitiesText(e.target.value)}
              placeholder="VD: Wi-Fi tốc độ cao, Bồn tắm, Ban công riêng, TV 55 inch"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-end gap-3 border-t border-[#efe8dc] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-5 text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              Đóng
            </button>
            {canManage && (
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#24473d] px-6 text-sm font-bold text-white hover:bg-[#1b362e] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <VsIcon name="save" className="text-base" />
                <span>{isUpdating ? "Đang lưu..." : "Lưu hạng phòng"}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
