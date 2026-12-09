"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { CccdCheckInCapture } from "./cccd-check-in-panel";
import {
  recognizeDesktopIdentityDocuments,
  type IdentityDocumentOcrResult,
} from "../utils/identity-document-ocr";

const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024;

export function convertMrzResultToCapture(result: IdentityDocumentOcrResult): CccdCheckInCapture {
  return {
    guestDisplayName: result.guestDisplayName || result.fullName || "",
    guestIdentityNumber: result.guestIdentityNumber || result.identityNumber || "",
    guestDateOfBirth: result.guestDateOfBirth || result.dateOfBirth,
    guestGender: result.guestGender || result.gender,
    guestNationality: result.guestNationality || result.nationality,
    guestResidencePlace: result.guestResidencePlace || result.residencePlace,
    documentKind: result.documentKind,
    mrzValid: result.mrzValid,
  };
}

export type IdentityDocumentBatchResult = {
  captures: CccdCheckInCapture[];
  errors: string[];
  acceptedCount: number;
};

export async function processIdentityDocumentFiles(
  rawFiles: File[],
  hotelId: string,
  onProgress?: (message: string) => void,
): Promise<IdentityDocumentBatchResult> {
  const captures: CccdCheckInCapture[] = [];
  const errors: string[] = [];

  const accepted = rawFiles.filter((file, index) => {
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type as (typeof ACCEPTED_IMAGE_TYPES)[number])) {
      errors.push(`Tệp ${index + 1}: định dạng không hợp lệ.`);
      return false;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      errors.push(`Tệp ${index + 1}: vượt quá 15MB.`);
      return false;
    }
    return true;
  });

  if (accepted.length) {
    onProgress?.(`Đang xử lý ${accepted.length} tài liệu`);
    for (const item of await recognizeDesktopIdentityDocuments(accepted, hotelId)) {
      if (item.success) captures.push(convertMrzResultToCapture(item));
      else errors.push(`Tệp ${item.index || "?"}: ${item.error}.`);
    }
  }

  return { captures, errors, acceptedCount: accepted.length };
}

export function extractImageFilesFromClipboard(
  clipboardData: DataTransfer | null | undefined,
): File[] {
  if (!clipboardData) return [];

  const extracted: File[] = [];
  if (clipboardData.items && clipboardData.items.length > 0) {
    let idx = 0;
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      const rawFile = item.getAsFile();
      if (!rawFile) continue;
      idx += 1;
      if (rawFile.name) {
        extracted.push(rawFile);
      } else {
        const ext = rawFile.type === "image/webp" ? "webp" : rawFile.type === "image/jpeg" ? "jpg" : "png";
        extracted.push(new File([rawFile], `clipboard-document-${idx}.${ext}`, { type: rawFile.type }));
      }
    }
  }

  if (extracted.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (file.type.startsWith("image/")) {
        extracted.push(file);
      }
    }
  }

  return extracted;
}

export function useIdentityDocumentUpload(
  hotelId: string,
  onCaptures: (captures: CccdCheckInCapture[]) => void,
  options?: { disabled?: boolean },
) {
  const disabled = options?.disabled ?? false;
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const processingRef = useRef(false);
  const onCapturesRef = useRef(onCaptures);

  useEffect(() => {
    onCapturesRef.current = onCaptures;
  }, [onCaptures]);

  const clearInput = useCallback((inputEl?: HTMLInputElement | null) => {
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (inputEl) inputEl.value = "";
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const processFiles = useCallback(
    async (rawFiles: File[], inputEl?: HTMLInputElement | null) => {
      if (!rawFiles.length || processingRef.current || disabled) return;

      processingRef.current = true;
      setIsProcessing(true);
      setError(null);

      try {
        const { captures, errors } = await processIdentityDocumentFiles(
          rawFiles,
          hotelId,
          setProgress,
        );
        if (captures.length) {
          const onCaptures = onCapturesRef.current;
          onCaptures(captures);
        }
        if (errors.length) setError(errors.join(" "));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Không thể nhận diện giấy tờ");
      } finally {
        processingRef.current = false;
        setIsProcessing(false);
        setProgress("");
        clearInput(inputEl);
      }
    },
    [clearInput, disabled, hotelId],
  );

  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files || []);
      await processFiles(files, event.target);
    },
    [processFiles],
  );

  const handleClipboardPaste = useCallback(
    async (event: ClipboardEvent | React.ClipboardEvent) => {
      if (disabled || processingRef.current) return false;
      const files = extractImageFilesFromClipboard(event.clipboardData);
      if (!files.length) return false;
      event.preventDefault();
      await processFiles(files);
      return true;
    },
    [disabled, processFiles],
  );

  const openFilePicker = useCallback(() => {
    if (disabled || processingRef.current) return;
    fileInputRef.current?.click();
  }, [disabled]);

  return {
    isProcessing,
    progress,
    error,
    clearError,
    fileInputRef,
    processFiles,
    handleFileChange,
    handleClipboardPaste,
    openFilePicker,
  };
}

export type DesktopDocumentOcrUploadProps = {
  hotelId: string;
  onCaptures: (captures: CccdCheckInCapture[]) => void;
  disabled?: boolean;
  variant?: "dropzone" | "compact-button";
  buttonLabel?: string;
  className?: string;
};

export function DesktopDocumentOcrUpload({
  hotelId,
  onCaptures,
  disabled = false,
  variant = "dropzone",
  buttonLabel = "Tải ảnh",
  className = "",
}: DesktopDocumentOcrUploadProps) {
  const [isDragging, setIsDragging] = useState(false);
  const {
    isProcessing,
    progress,
    error,
    fileInputRef,
    processFiles,
    handleFileChange,
    openFilePicker,
  } = useIdentityDocumentUpload(hotelId, onCaptures, { disabled });

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled && !isProcessing) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isProcessing) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length) await processFiles(dropped);
  };

  if (variant === "compact-button") {
    return (
      <div className={`inline-flex flex-col items-start gap-1.5 ${className}`}>
        <button
          type="button"
          onClick={openFilePicker}
          disabled={disabled || isProcessing}
          aria-label="Tải ảnh hộ chiếu hoặc thị thực"
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          ) : (
            <svg className="h-4 w-4 shrink-0 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
          )}
          <span>{isProcessing ? "Đang nhận diện..." : buttonLabel}</span>
          <span className="sr-only">Ảnh hộ chiếu / thị thực</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled || isProcessing}
          onChange={handleFileChange}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />

        {isProcessing ? (
          <div role="status" aria-live="polite" className="text-xs font-medium text-blue-700">
            {progress}
          </div>
        ) : null}

        {error ? (
          <div role="alert" aria-live="assertive" className="max-w-sm rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-800">
            {error}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <section
      className={`relative cursor-pointer rounded-xl border-2 border-dashed px-4 py-3 text-center transition-all ${
        isDragging
          ? "border-blue-600 bg-blue-50/90 shadow-md ring-4 ring-blue-100"
          : "bg-blue-50/40 hover:border-blue-500 hover:bg-blue-50/70"
      } ${className}`}
      style={{ borderColor: isDragging ? "#2563eb" : "#93c5fd" }}
      aria-label="Tải ảnh hộ chiếu hoặc thị thực"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={openFilePicker}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600">
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>

        <span className="text-sm sm:text-base font-bold text-slate-800">
          Kéo thả ảnh hộ chiếu / CCCD vào đây hoặc nhấn để chọn
        </span>
        <span className="text-xs text-slate-500 font-medium">
          (Hỗ trợ JPG, PNG, WEBP — tối đa 50 ảnh)
        </span>
        <span className="sr-only">Ảnh hộ chiếu / thị thực</span>
      </div>

      <input
        ref={fileInputRef}
        id="desktop-document-file-input"
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || isProcessing}
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />

      {isProcessing ? (
        <div role="status" aria-live="polite" className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-2.5 text-xs font-semibold text-blue-800">
          <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <span>{progress}</span>
        </div>
      ) : null}

      {error ? (
        <div role="alert" aria-live="assertive" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-left text-xs font-medium text-red-800">
          <p className="font-bold">Một số tệp không nhận diện được:</p>
          <p className="mt-0.5">{error}</p>
        </div>
      ) : null}
    </section>
  );
}
