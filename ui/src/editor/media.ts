import type { Element, MediaBookmark, MediaOptions } from "../model.ts";

/** 비디오·오디오 요소 */
export type MediaElement = Element & { content: { type: "video" | "audio"; assetId: string; media: MediaOptions } };

export const isMedia = (el: Element | null | undefined): el is MediaElement => !!el && (el.content.type === "video" || el.content.type === "audio");

/** 볼륨 단계 (재생 탭 › 볼륨) */
export const VOLUMES: [string, number][] = [
  ["낮음", 25],
  ["중간", 50],
  ["높음", 100],
  ["음소거", 0],
];

/** ms → "분:초.백분의" (예: 83450 → "1:23.45") */
export function fmtTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${m}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** "분:초.소수" 또는 "초" → ms (못 읽으면 null) */
export function parseTime(text: string): number | null {
  const t = text.trim();
  const m = /^(?:(\d+):)?(\d+(?:\.\d*)?)$/.exec(t);
  if (!m) return null;
  return Math.round(((m[1] ? Number(m[1]) * 60 : 0) + Number(m[2])) * 1000);
}

/** 겹치지 않는 새 책갈피 id */
export function newBookmarkId(marks: MediaBookmark[]): string {
  let n = marks.length + 1;
  while (marks.some((b) => b.id === `b${n}`)) n++;
  return `b${n}`;
}

/** 책갈피 추가: 시각 순으로 정렬하고 이름은 "책갈피 n" (같은 시각이면 그대로 둔다) */
export function addBookmark(marks: MediaBookmark[], timeMs: number): MediaBookmark[] {
  const t = Math.max(0, Math.round(timeMs));
  if (marks.some((b) => Math.abs(b.timeMs - t) < 50)) return marks;
  const id = newBookmarkId(marks);
  return [...marks, { id, name: `책갈피 ${id.slice(1)}`, timeMs: t }].sort((a, b) => a.timeMs - b.timeMs);
}

/** 트리밍 구간을 파일 길이 안으로 맞춘다 (끝이 길이와 같으면 저장하지 않음) */
export function clampTrim(start: number, end: number, durationMs: number): { trimStartMs?: number; trimEndMs?: number } {
  const d = Math.max(0, Math.round(durationMs));
  const s = Math.min(Math.max(0, Math.round(start)), Math.max(0, d - 100));
  const e = Math.max(s + 100, Math.min(d, Math.round(end)));
  return { trimStartMs: s > 0 ? s : undefined, trimEndMs: e < d ? e : undefined };
}
