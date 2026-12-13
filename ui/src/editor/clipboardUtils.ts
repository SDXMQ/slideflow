export type DroppedMediaKind = "image" | "video" | "audio";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "ogv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "m4a", "flac", "aac"]);

/** 드롭/붙여넣기 파일의 MIME 또는 확장자로 지원 미디어 종류를 판별한다 */
export function classifyDroppedFile(name: string, mime: string): DroppedMediaKind | null {
  const m = mime.trim().toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m && m !== "application/octet-stream") return null;

  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}

export interface PasteSourceInput {
  internalCopyFresh: boolean;
  hasInternalClipboard: boolean;
  hasImage: boolean;
  plainText: string;
}

/** Ctrl+V 시 내부 복사본·시스템 이미지·시스템 텍스트 중 무엇을 붙여넣을지 고른다 */
export function choosePasteSource(opts: PasteSourceInput): "internal" | "image" | "text" | "none" {
  if (opts.internalCopyFresh && opts.hasInternalClipboard) return "internal";
  if (opts.hasImage) return "image";
  if (opts.plainText.trim().length > 0) return "text";
  if (opts.hasInternalClipboard) return "internal";
  return "none";
}

/** 클립보드 줄바꿈(\r\n, \r)을 \n 으로 통일한다 */
export function normalizePastedText(raw: string): string {
  return raw.replace(/\r\n?/g, "\n");
}
