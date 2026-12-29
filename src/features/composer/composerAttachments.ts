import type { ClipboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../../shared/errors";
import type { ImageAttachment } from "../runtime/sessionInput";

export function splitAttachmentPaths(paths: string[], directory: boolean) {
  const files: string[] = [];
  const images: string[] = [];
  for (const path of new Set(paths)) {
    if (!directory && /\.(avif|png|jpe?g|gif|webp|bmp)$/i.test(path)) images.push(path);
    else files.push(path);
  }
  return { files, images };
}

export async function pasteComposerImage(event: ClipboardEvent<HTMLElement>,
  setImages: (append: (images: ImageAttachment[]) => ImageAttachment[]) => void, onError: (error: string) => void) {
  const item = Array.from(event.clipboardData.items).find((entry) => entry.type.startsWith("image/"));
  const file = item?.getAsFile();
  if (!file) return;
  event.preventDefault();
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("无法读取剪贴板图片"));
      reader.onerror = () => reject(reader.error ?? new Error("无法读取剪贴板图片"));
      reader.readAsDataURL(file);
    });
    if (!("__TAURI_INTERNALS__" in window)) {
      setImages((current) => [...current, { name: `粘贴图片 ${current.length + 1}`, url }]);
    } else {
      const path = await invoke<string>("save_pasted_image", { dataUrl: url });
      setImages((current) => [...current, { name: path.split(/[\\/]/).pop() ?? "粘贴图片", path }]);
    }
    onError("");
  } catch (error) {
    onError(errorMessage(error));
  }
}
