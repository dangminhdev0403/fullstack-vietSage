export function downloadExcelFile(template: { base64: string; mimeType: string; fileName: string }) {
  const binary = atob(template.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: template.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = template.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readExcelFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.slice(result.indexOf(",") + 1);
      if (!base64) {
        reject(new Error("Không thể đọc nội dung file Excel."));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Lỗi khi đọc file Excel từ máy tính."));
    reader.onabort = () => reject(new Error("Đã dừng đọc file Excel."));
    reader.readAsDataURL(file);
  });
}
