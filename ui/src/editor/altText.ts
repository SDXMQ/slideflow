export type AltStatus = "decorative" | "ok" | "filename" | "empty";

/** 파일 이름이나 스크린샷 자동 이름 그대로인 대체 텍스트인지 판별한다 */
export function isFilenameLikeAlt(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^[^\r\n]+\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?|heic)$/i.test(t)) return true;
  return /^(img|image|photo|pic|screenshot|스크린샷|화면\s*캡처)[_\-\s]?\d*$/i.test(t);
}

/** 그림 대체 텍스트의 현재 상태를 판정한다 */
export function altTextStatus(alt: string, decorative?: boolean): AltStatus {
  if (decorative) return "decorative";
  const t = alt.trim();
  if (!t) return "empty";
  if (isFilenameLikeAlt(t)) return "filename";
  return "ok";
}

/** 장식용 토글 시 입력한 alt 문자열은 유지한 채 이미지 콘텐츠를 갱신한다 */
export function buildImageAltContent<T extends { type: "image"; alt: string; decorative?: boolean }>(
  content: T,
  alt: string,
  decorative: boolean,
): T {
  return { ...content, alt: alt.trim(), decorative };
}
